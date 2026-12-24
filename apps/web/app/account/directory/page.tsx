import { auth } from "@clerk/nextjs/server";
import { linkClass } from "@repo/ui/components/links";
import Link from "next/link";
import { DirectoryList } from "@/components/directory-list";
import { PageMain, PageTitle } from "@/components/page";

export const metadata = {
  title: "Member directory",
  robots: { index: false },
};

export default async function DirectoryPage() {
  await auth.protect();

  return (
    <PageMain className="space-y-8">
      <PageTitle
        title="Member directory"
        intro="People who chose to be listed. Visible only when signed in."
      />
      <p className="text-sm">
        <Link href="/account#directory" className={linkClass}>
          Manage your own listing
        </Link>
      </p>
      <DirectoryList />
    </PageMain>
  );
}
