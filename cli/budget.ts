#!/usr/bin/env node
/** budget — envelope budgeting from the command line, talking to a self-hosted server. */

import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { Api } from "./api.ts";
import type { Config } from "./config.ts";
import { deleteConfig, loadConfig, readConfigFile, saveConfig } from "./config.ts";
import { changedFields, formatMoney, isValidIsoDate, parseMoneyInput, resolveEditAmount, table } from "./format.ts";
import { resolveName } from "./resolve.ts";

/** Injected at compile time by `bun build --define`; absent when run straight from source. */
declare const BUDGET_VERSION: string | undefined;

const version = typeof BUDGET_VERSION === "string" ? BUDGET_VERSION : "dev";

type Account = { id: number; name: string; type: string; closed: boolean; balance: number };
type AccountsResponse = { currency: string; accounts: Account[] };

type Category = { id: number; groupId: number; group: string; name: string; assigned: number; activity: number; available: number };
type CategoriesResponse = { month: string; currency: string; readyToAssign: number; categories: Category[] };

type TransactionRow = {
  id: number;
  date: string;
  payee: string | null;
  categoryName: string | null;
  memo: string | null;
  amount: number;
  cleared: boolean;
  transferAccountName: string | null;
};
type TransactionsResponse = { account: { id: number; name: string }; total: number; rows: TransactionRow[] };
type SearchResponse = { total: number; rows: (TransactionRow & { accountName: string })[] };

type ImportRow = {
  line: number;
  date: string;
  payee: string;
  categoryName: string | null;
  amount: number;
  status: "new" | "duplicate" | "revised";
  existingAmount: number | null;
  transferAccountName: string | null;
};
type ImportResponse = { ok: true; rows: ImportRow[]; count: number };

type TransactionDetail = {
  id: number;
  accountId: number;
  accountName: string;
  date: string;
  payee: string;
  memo: string;
  amount: number;
  cleared: boolean;
  categoryId: number | null;
  categoryName: string | null;
  transferAccountId: number | null;
  transferAccountName: string | null;
};

type UndoResponse = { ok: boolean; label?: string };

const commonOptions = { json: { type: "boolean" } } as const;

const usage = `budget — envelope budgeting from the command line

Usage: budget <command> [options]

Commands:
  login [url]                  Store the server URL and an API token
  logout                       Delete the stored config
  accounts [--all]             Accounts with balances (--all includes closed)
  categories [YYYY-MM]         Ready to Assign and what's available per category
  category add <name> --group <group>   Add a category
  category rename <category> <new name> Rename a category
  category hide <category>              Hide a category from this month on
  tx [account] [-n 20] [-s q]  Transactions of an account (default: default account);
                               -s without an account searches all accounts
  add <amount> <payee> [-a account] [-c category] [-d YYYY-MM-DD] [-m memo] [--inflow] [--cleared]
  edit <id> [--amount 17.50] [--inflow | --outflow] [-d YYYY-MM-DD] [-p payee] [-c category | --no-category] [-m memo] [--cleared | --uncleared] [--account <account> | --transfer-to <account>]
  delete <id...>               Delete transactions (a transfer loses both legs)
  transfer <amount> --from <account> --to <account> [-c category] [-d YYYY-MM-DD] [-m memo] [--cleared]
  import <account> <file.csv> [--dry-run]  Import a budget-format CSV, skipping duplicates
  assign <amount> <category> [--from category] [--month YYYY-MM]
  assign --set <amount> <category> [--from category] [--month YYYY-MM]  Set what's available to <amount>
  undo                         Undo the last change
  version                     Print the version

Options:
  --json                       Print the result as JSON and nothing else
  -v, --version                Print the version
  -h, --help                   Show this help

BUDGET_URL and BUDGET_TOKEN override the stored config.`;

/** Client built from the stored config; throws when not logged in. */
function connect(): { api: Api; config: Config } {
  const config = loadConfig();
  return { api: new Api(config.url, config.token), config };
}

async function listAccounts(api: Api): Promise<Account[]> {
  const { accounts } = await api.get<AccountsResponse>("/accounts");
  return accounts;
}

async function resolveCategory(api: Api, query: string, month: string) {
  const { categories } = await api.get<CategoriesResponse>(`/categories?month=${encodeURIComponent(month)}`);
  const items = categories.map((category) => ({
    ...category,
    qualifiedName: `${category.group}/${category.name}`,
  }));
  return resolveName(items, query, "category");
}

function currentMonth(): string {
  return todayIso().slice(0, 7);
}

function todayIso(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function printJson(value: unknown): void {
  console.log(JSON.stringify(value, null, 2));
}

function printLines(lines: string[]): void {
  for (const line of lines) console.log(line);
}

type Prompter = {
  ask: (question: string) => Promise<string>;
  askHidden: (question: string) => Promise<string>;
  close: () => void;
};

/** One stdin session asking on stderr, so `--json` output stays clean. Hidden questions don't echo. */
function createPrompter(): Prompter {
  const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: true });
  let muted = false;
  let closed = false;
  let pending: ((answer: string) => void) | null = null;
  (rl as unknown as { _writeToOutput: (text: string) => void })._writeToOutput = (text) => {
    if (!muted) process.stderr.write(text);
  };
  // Stdin ending (piped input, ^D) answers empty instead of hanging or throwing.
  rl.on("close", () => {
    closed = true;
    pending?.("");
  });

  const question = (prompt: string, hidden: boolean) =>
    closed ? Promise.resolve("") : new Promise<string>((resolve) => {
      const finish = (answer: string) => {
        pending = null;
        muted = false;
        resolve(answer.trim());
      };
      pending = finish;
      rl.question(prompt, (answer) => {
        if (hidden) process.stderr.write("\n");
        finish(answer);
      });
      muted = hidden;
    });

  return {
    ask: (prompt) => question(prompt, false),
    askHidden: (prompt) => question(prompt, true),
    close: () => rl.close(),
  };
}

async function askDefaultAccount(prompter: Prompter, accounts: Account[]): Promise<string | undefined> {
  if (accounts.length === 0) return undefined;
  process.stderr.write("\nAccounts:\n");
  accounts.forEach((account, index) => process.stderr.write(`  ${index + 1}. ${account.name}\n`));
  const answer = await prompter.ask("Default account (number, empty for none): ");
  if (answer === "") return undefined;
  const index = Number(answer);
  if (!Number.isInteger(index) || index < 1 || index > accounts.length) {
    process.stderr.write(`Ignoring "${answer}": not an account number.\n`);
    return undefined;
  }
  return accounts[index - 1].name;
}

async function login(args: string[]): Promise<void> {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: commonOptions });
  const stored = readConfigFile();
  const url = positionals[1] ?? stored?.url;
  if (!url) throw new Error("Usage: budget login <url>");

  const prompter = createPrompter();
  try {
    const token = await prompter.askHidden(`API token for ${url}: `);
    if (token === "") throw new Error("No token given.");
    const response = await new Api(url, token).get<AccountsResponse>("/accounts");
    saveConfig({ url, token, defaultAccount: stored?.defaultAccount });

    if (values.json) {
      printJson(response);
      return;
    }

    const defaultAccount = process.stdin.isTTY
      ? await askDefaultAccount(prompter, response.accounts)
      : stored?.defaultAccount;
    saveConfig({ url, token, defaultAccount });
    console.log(`Logged in to ${url}.${defaultAccount ? ` Default account: ${defaultAccount}.` : ""}`);
  } finally {
    prompter.close();
  }
}

function logout(args: string[]): void {
  const { values } = parseArgs({ args, allowPositionals: true, options: commonOptions });
  deleteConfig();
  if (values.json) printJson({ ok: true });
  else console.log("Logged out.");
}

async function accounts(args: string[]): Promise<void> {
  const options = { ...commonOptions, all: { type: "boolean" } } as const;
  const { values } = parseArgs({ args, allowPositionals: true, options });
  const { api } = connect();
  const response = await api.get<AccountsResponse>(values.all ? "/accounts?all=1" : "/accounts");
  if (values.json) return printJson(response);

  const rows = response.accounts.map((account) => [account.name, account.type, formatMoney(account.balance)]);
  printLines(table(rows, ["l", "l", "r"]));
}

async function categories(args: string[]): Promise<void> {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: commonOptions });
  const month = positionals[1] ?? currentMonth();
  const { api } = connect();
  const response = await api.get<CategoriesResponse>(`/categories?month=${encodeURIComponent(month)}`);
  if (values.json) return printJson(response);

  console.log(`Ready to Assign  ${formatMoney(response.readyToAssign)}`);
  const rows = response.categories.map((category) => [`  ${category.name}`, formatMoney(category.available)]);
  const lines = table(rows, ["l", "r"]);
  let group: string | null = null;
  response.categories.forEach((category, index) => {
    if (category.group !== group) {
      group = category.group;
      console.log("");
      console.log(group);
    }
    console.log(lines[index]);
  });
}

async function transactions(args: string[]): Promise<void> {
  const options = {
    ...commonOptions,
    limit: { type: "string", short: "n" },
    search: { type: "string", short: "s" },
  } as const;
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options });
  if (values.limit && !/^[1-9]\d*$/.test(values.limit)) throw new Error(`Invalid count "${values.limit}".`);
  const { api, config } = connect();
  const params = new URLSearchParams();
  if (values.search) params.set("search", values.search);
  if (values.limit) params.set("limit", values.limit);
  const search = params.toString() === "" ? "" : `?${params.toString()}`;

  const payeeCell = (row: TransactionRow) =>
    row.transferAccountName ? `Transfer: ${row.transferAccountName}` : (row.payee ?? "");

  // A search without an account looks through all accounts.
  if (positionals[1] === undefined && values.search) {
    const response = await api.get<SearchResponse>(`/transactions${search}`);
    if (values.json) return printJson(response);
    const rows = response.rows.map((row) => [
      `#${row.id}`,
      row.date,
      row.accountName,
      payeeCell(row),
      row.categoryName ?? "",
      formatMoney(row.amount),
      row.cleared ? "✓" : "",
    ]);
    return printLines(table(rows, ["l", "l", "l", "l", "l", "r", "l"]));
  }

  const query = positionals[1] ?? config.defaultAccount;
  if (!query) throw new Error("No account given and no default account set.");
  const account = resolveName(await listAccounts(api), query, "account");
  const response = await api.get<TransactionsResponse>(`/accounts/${account.id}/transactions${search}`);
  if (values.json) return printJson(response);

  const rows = response.rows.map((row) => [
    `#${row.id}`,
    row.date,
    payeeCell(row),
    row.categoryName ?? "",
    formatMoney(row.amount),
    row.cleared ? "✓" : "",
  ]);
  printLines(table(rows, ["l", "l", "l", "l", "r", "l"]));
}

async function add(args: string[]): Promise<void> {
  const options = {
    ...commonOptions,
    account: { type: "string", short: "a" },
    category: { type: "string", short: "c" },
    date: { type: "string", short: "d" },
    memo: { type: "string", short: "m" },
    inflow: { type: "boolean" },
    cleared: { type: "boolean" },
  } as const;
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options });

  const rawAmount = positionals[1];
  const payee = positionals.slice(2).join(" ");
  if (!rawAmount || payee === "") throw new Error("Usage: budget add <amount> <payee> [options]");
  const parsed = parseMoneyInput(rawAmount);
  if (parsed === null) throw new Error(`Invalid amount "${rawAmount}"`);
  const amount = values.inflow ? Math.abs(parsed) : -Math.abs(parsed);
  const date = values.date ?? todayIso();
  if (!isValidIsoDate(date)) throw new Error(`Invalid date "${date}" (expected YYYY-MM-DD).`);

  const { api, config } = connect();
  const accountQuery = values.account ?? config.defaultAccount;
  if (!accountQuery) throw new Error("No account given and no default account set.");
  const account = resolveName(await listAccounts(api), accountQuery, "account");
  const category = values.category ? await resolveCategory(api, values.category, date.slice(0, 7)) : null;

  const payload = {
    accountId: account.id,
    date,
    payee,
    memo: values.memo ?? "",
    cleared: values.cleared === true,
    amount,
    categoryId: category?.id ?? null,
  };
  const response = await api.post<{ ok: true }>("/transactions", payload);
  if (values.json) return printJson({ ...payload, ...response });

  const details = [account.name, category?.qualifiedName, payload.date].filter((part) => part !== undefined);
  console.log(`Added ${formatMoney(amount)}  ${payee}  (${details.join(" · ")})`);
}

/** The fields `edit` can change, rendered for the before/after line. */
function editableFields(
  row: { date: string; payee: string; memo: string; amount: number; cleared: boolean },
  categoryName: string | null
): Record<string, string> {
  return {
    date: row.date,
    payee: row.payee || "—",
    memo: row.memo || "—",
    amount: formatMoney(row.amount),
    cleared: row.cleared ? "✓" : "—",
    category: categoryName ?? "—",
  };
}

async function edit(args: string[]): Promise<void> {
  const options = {
    ...commonOptions,
    amount: { type: "string" },
    category: { type: "string", short: "c" },
    "no-category": { type: "boolean" },
    date: { type: "string", short: "d" },
    payee: { type: "string", short: "p" },
    memo: { type: "string", short: "m" },
    inflow: { type: "boolean" },
    outflow: { type: "boolean" },
    cleared: { type: "boolean" },
    uncleared: { type: "boolean" },
    account: { type: "string" },
    "transfer-to": { type: "string" },
  } as const;
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options });

  const rawId = positionals[1];
  const id = Number(rawId);
  if (!rawId || !Number.isInteger(id)) throw new Error("Usage: budget edit <id> [options]");
  if (values.category && values["no-category"]) throw new Error("Pass either -c or --no-category, not both.");
  if (values.cleared && values.uncleared) throw new Error("Pass either --cleared or --uncleared, not both.");
  if (values.inflow && values.outflow) throw new Error("Pass either --inflow or --outflow, not both.");
  if (values.account && values["transfer-to"]) throw new Error("Pass either --account or --transfer-to, not both.");
  if (values.date !== undefined && !isValidIsoDate(values.date)) {
    throw new Error(`Invalid date "${values.date}" (expected YYYY-MM-DD).`);
  }

  let magnitude: number | null = null;
  if (values.amount !== undefined) {
    const parsed = parseMoneyInput(values.amount);
    if (parsed === null) throw new Error(`Invalid amount "${values.amount}"`);
    magnitude = Math.abs(parsed);
  }

  const { api } = connect();
  const row = await api.get<TransactionDetail>(`/transactions/${id}`);

  const amount = resolveEditAmount(row.amount, magnitude, values.inflow === true, values.outflow === true);
  const date = values.date ?? row.date;
  const category = values.category ? await resolveCategory(api, values.category, date.slice(0, 7)) : null;
  const accountList = values.account || values["transfer-to"] ? await listAccounts(api) : [];
  const moveTo = values.account ? resolveName(accountList, values.account, "account") : null;
  const transferTo = values["transfer-to"] ? resolveName(accountList, values["transfer-to"], "account") : null;

  const payload: Record<string, unknown> = {};
  if (values.date !== undefined) payload.date = values.date;
  if (values.payee !== undefined) payload.payee = values.payee;
  if (values.memo !== undefined) payload.memo = values.memo;
  if (amount !== undefined) payload.amount = amount;
  if (values.cleared) payload.cleared = true;
  if (values.uncleared) payload.cleared = false;
  if (category) payload.categoryId = category.id;
  if (values["no-category"]) payload.categoryId = null;
  if (moveTo) payload.accountId = moveTo.id;
  if (transferTo) payload.transferAccountId = transferTo.id;

  if (Object.keys(payload).length === 0) {
    throw new Error(
      "Nothing to change. Usage: budget edit <id> [--amount 17.50] [--inflow | --outflow] [-d YYYY-MM-DD] [-p payee] [-c category | --no-category] [-m memo] [--cleared | --uncleared] [--account <account> | --transfer-to <account>]"
    );
  }

  const response = await api.patch<{ ok: true }>(`/transactions/${id}`, payload);
  if (values.json) return printJson({ id, ...payload, ...response });

  const merged = { ...row, ...payload } as TransactionDetail;
  const mergedCategory = values["no-category"] ? null : (category?.qualifiedName ?? row.categoryName);
  const changes = changedFields(editableFields(row, row.categoryName), editableFields(merged, mergedCategory));
  if (moveTo) changes.push(`account ${row.accountName} → ${moveTo.name}`);
  if (transferTo) changes.push(`${row.transferAccountName ? "transfer" : "payee"} ${row.transferAccountName ?? row.payee} → Transfer: ${transferTo.name}`);
  const name = row.transferAccountName ? `Transfer: ${row.transferAccountName}` : merged.payee;
  const transfer = row.transferAccountId === null && !transferTo ? "" : " (transfer, both legs)";
  console.log(`Edited #${id}  ${name}  ${changes.join("  ")}${transfer}`);
}

async function deleteTransactions(args: string[]): Promise<void> {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: commonOptions });
  const ids = positionals.slice(1).map(Number);
  if (ids.length === 0 || ids.some((id) => !Number.isInteger(id))) throw new Error("Usage: budget delete <id...>");

  const { api } = connect();
  const deleted: TransactionDetail[] = [];
  for (const id of ids) {
    const row = await api.get<TransactionDetail>(`/transactions/${id}`);
    await api.delete<{ ok: true }>(`/transactions/${id}`);
    deleted.push(row);
    if (values.json) continue;
    const name = row.transferAccountName ? `Transfer: ${row.transferAccountName}` : row.payee;
    const transfer = row.transferAccountId === null ? "" : ", transfer, both legs";
    console.log(`Deleted #${id}  ${name}  ${formatMoney(row.amount)}  (${row.accountName} · ${row.date}${transfer})`);
  }
  if (values.json) printJson({ ok: true, deleted });
}

async function transfer(args: string[]): Promise<void> {
  const options = {
    ...commonOptions,
    from: { type: "string" },
    to: { type: "string" },
    category: { type: "string", short: "c" },
    date: { type: "string", short: "d" },
    memo: { type: "string", short: "m" },
    cleared: { type: "boolean" },
  } as const;
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options });

  const rawAmount = positionals[1];
  if (!rawAmount || !values.from || !values.to) {
    throw new Error("Usage: budget transfer <amount> --from <account> --to <account> [options]");
  }
  const parsed = parseMoneyInput(rawAmount);
  if (parsed === null) throw new Error(`Invalid amount "${rawAmount}"`);
  const amount = Math.abs(parsed);
  const date = values.date ?? todayIso();
  if (!isValidIsoDate(date)) throw new Error(`Invalid date "${date}" (expected YYYY-MM-DD).`);

  const { api } = connect();
  const accountList = await listAccounts(api);
  const from = resolveName(accountList, values.from, "account");
  const to = resolveName(accountList, values.to, "account");
  const category = values.category ? await resolveCategory(api, values.category, date.slice(0, 7)) : null;
  if (category && (from.type === "tracking") === (to.type === "tracking")) {
    throw new Error("A category only applies to a transfer between a budget and a tracking account.");
  }

  const payload = {
    fromAccountId: from.id,
    toAccountId: to.id,
    date,
    amount,
    memo: values.memo ?? "",
    cleared: values.cleared === true,
    categoryId: category?.id ?? null,
  };
  const response = await api.post<{ ok: true }>("/transfers", payload);
  if (values.json) return printJson({ ...payload, ...response });

  const details = [category?.qualifiedName, payload.date].filter((part) => part !== undefined);
  console.log(`Transferred ${formatMoney(amount)}  ${from.name} → ${to.name}  (${details.join(" · ")})`);
}

async function assign(args: string[]): Promise<void> {
  const options = {
    ...commonOptions,
    from: { type: "string" },
    month: { type: "string" },
    set: { type: "string" },
  } as const;
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options });

  // `assign <amount> <category>` moves an amount; `assign --set <amount> <category>` sets what's available.
  const setting = values.set !== undefined;
  const rawAmount = setting ? values.set : positionals[1];
  const categoryQuery = positionals.slice(setting ? 1 : 2).join(" ");
  if (!rawAmount || categoryQuery === "") {
    throw new Error(
      "Usage: budget assign <amount> <category> | budget assign --set <amount> <category> [--from category] [--month YYYY-MM]"
    );
  }
  const parsed = parseMoneyInput(rawAmount);
  if (parsed === null || (!setting && parsed <= 0)) throw new Error(`Invalid amount "${rawAmount}"`);
  const month = values.month ?? currentMonth();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error(`Invalid month "${month}" (expected YYYY-MM).`);

  const { api } = connect();
  const category = await resolveCategory(api, categoryQuery, month);
  const from = values.from ? await resolveCategory(api, values.from, month) : null;
  const amount = setting ? parsed - category.available : parsed;
  const source = from?.qualifiedName ?? "Ready to Assign";

  if (amount === 0) {
    if (values.json) return printJson({ month, categoryId: category.id, amount: 0, ok: true });
    console.log(`${category.qualifiedName} already has ${formatMoney(parsed)} available  (${month})`);
    return;
  }

  const payload = { month, categoryId: category.id, fromCategoryId: from?.id ?? null, amount };
  const response = await api.post<{ ok: true }>("/assignments", payload);
  if (values.json) return printJson({ ...payload, ...response });

  const { readyToAssign } = await api.get<CategoriesResponse>(`/categories?month=${encodeURIComponent(month)}`);
  const move =
    amount > 0
      ? `${formatMoney(amount)}  ${source} → ${category.qualifiedName}`
      : `${formatMoney(-amount)}  ${category.qualifiedName} → ${source}`;
  const prefix = setting ? `Set ${category.qualifiedName} to ${formatMoney(parsed)}: moved` : "Assigned";
  console.log(`${prefix} ${move}  (${month} · Ready to Assign ${formatMoney(readyToAssign)})`);
}

async function category(args: string[]): Promise<void> {
  const options = { ...commonOptions, group: { type: "string", short: "g" } } as const;
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options });
  const [, action, query, ...rest] = positionals;
  const { api } = connect();

  if (action === "add") {
    const name = [query, ...rest].filter((part) => part !== undefined).join(" ");
    if (name === "" || !values.group) throw new Error("Usage: budget category add <name> --group <group>");
    const { categories } = await api.get<CategoriesResponse>(`/categories?month=${currentMonth()}`);
    const groups = [...new Map(categories.map((c) => [c.groupId, { id: c.groupId, name: c.group }])).values()];
    const group = resolveName(groups, values.group, "group");
    const response = await api.post<{ ok: true; id: number }>("/categories", { groupId: group.id, name });
    if (values.json) return printJson({ groupId: group.id, name, ...response });
    console.log(`Added category ${group.name}/${name.trim()}`);
    return;
  }

  if (action === "rename" || action === "hide") {
    const newName = rest.join(" ");
    if (!query || (action === "rename" && newName === "")) {
      throw new Error("Usage: budget category rename <category> <new name> | budget category hide <category>");
    }
    const target = await resolveCategory(api, query, currentMonth());
    const payload = action === "rename" ? { name: newName } : { hidden: true };
    const response = await api.patch<{ ok: true }>(`/categories/${target.id}`, payload);
    if (values.json) return printJson({ id: target.id, ...payload, ...response });
    console.log(
      action === "rename"
        ? `Renamed ${target.qualifiedName} → ${target.group}/${newName.trim()}`
        : `Hid ${target.qualifiedName} from ${currentMonth()} on`
    );
    return;
  }

  throw new Error("Usage: budget category add|rename|hide …");
}

const importStatusLabels: Record<ImportRow["status"], string> = { new: "NEW", duplicate: "DUPLICATE", revised: "REVISED" };

async function importCsv(args: string[]): Promise<void> {
  const options = { ...commonOptions, "dry-run": { type: "boolean" } } as const;
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options });
  const [, accountQuery, file] = positionals;
  if (!accountQuery || !file) throw new Error("Usage: budget import <account> <file.csv> [--dry-run]");
  const csv = readFileSync(file, "utf8");

  const { api } = connect();
  const account = resolveName(await listAccounts(api), accountQuery, "account");
  const dryRun = values["dry-run"] === true;
  const response = await api.post<ImportResponse>(`/accounts/${account.id}/import`, { csv, dryRun });
  if (values.json) return printJson(response);

  const rows = response.rows.map((row) => [
    importStatusLabels[row.status],
    row.date,
    row.transferAccountName ? `Transfer: ${row.transferAccountName}` : row.payee,
    row.categoryName ?? "",
    row.existingAmount === null ? formatMoney(row.amount) : `${formatMoney(row.existingAmount)} → ${formatMoney(row.amount)}`,
  ]);
  printLines(table(rows, ["l", "l", "l", "l", "r"]));

  const count = (status: ImportRow["status"]) => response.rows.filter((row) => row.status === status).length;
  const summary = `${count("new")} new, ${count("revised")} revised, ${count("duplicate")} duplicates skipped`;
  console.log("");
  console.log(dryRun ? `Dry run for ${account.name}: ${summary}. Nothing written.` : `Imported into ${account.name}: ${summary}.`);
}

async function undo(args: string[]): Promise<void> {
  const { values } = parseArgs({ args, allowPositionals: true, options: commonOptions });
  const { api } = connect();
  const response = await api.post<UndoResponse>("/undo", {});
  if (values.json) return printJson(response);
  console.log(response.ok ? `Undid: ${response.label ?? "last change"}` : "Nothing to undo.");
}

function printVersion(): void {
  console.log(version);
}

const commands: Record<string, ((args: string[]) => void | Promise<void>) | undefined> = {
  login,
  logout,
  accounts,
  categories,
  category,
  tx: transactions,
  add,
  edit,
  delete: deleteTransactions,
  transfer,
  import: importCsv,
  assign,
  undo,
  version: printVersion,
};

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const isHelpFlag = (arg: string | undefined) => arg === "-h" || arg === "--help";
  if (args.length === 0 || isHelpFlag(args[0]) || isHelpFlag(args[1])) {
    console.log(usage);
    return;
  }

  const isVersionFlag = (arg: string | undefined) => arg === "-v" || arg === "--version";
  if (isVersionFlag(args[0])) {
    printVersion();
    return;
  }

  const name = args.find((arg) => !arg.startsWith("-"));
  const command = name !== undefined && Object.hasOwn(commands, name) ? commands[name] : undefined;
  if (!command) {
    process.stderr.write(`Unknown command: ${name ?? ""}\n\n${usage}\n`);
    process.exit(1);
  }
  await command(args);
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
