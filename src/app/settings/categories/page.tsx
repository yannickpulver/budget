import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { isLinkableAccountType, listAccounts, listCategoryGroupsAdmin } from "@/lib/queries";
import { CategoriesEditor } from "./categories-editor";

export const metadata: Metadata = {
  title: "Categories · budget",
};

// Reads the live database on every request. Without this, `next build`
// prerenders the page against the empty build-time DB and serves that
// "no categories yet" HTML after each deploy until something revalidates.
export const dynamic = "force-dynamic";

export default function CategoriesSettingsPage() {
  const groups = listCategoryGroupsAdmin();
  const accounts = listAccounts()
    .filter((a) => !a.closed && isLinkableAccountType(a.type))
    .map(({ id, name }) => ({ id, name }));

  return (
    <div className="flex flex-1 flex-col">
      <header className="flex items-center gap-3 border-b border-border px-4 py-3">
        <Link
          href="/"
          aria-label="Back to budget"
          className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
        </Link>
        <div>
          <h1 className="text-sm font-semibold">Categories</h1>
          <p className="text-xs text-muted-foreground">
            Create, rename, hide, and drag to reorder category groups and categories — use the
            &ldquo;Move to…&rdquo; select to move a category into another group. Hidden categories
            stay in your budget history but drop off the budget view and new transactions. Only
            unused groups/categories can be deleted outright. &ldquo;Follow account&rdquo; makes a
            category&rsquo;s available match an account&rsquo;s balance from this month on.
          </p>
        </div>
      </header>

      <div className="px-4 py-4">
        <CategoriesEditor groups={groups} accounts={accounts} />
      </div>
    </div>
  );
}
