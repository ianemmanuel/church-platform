import { auth } from "@clerk/nextjs/server";
import { PageMain, PageTitle } from "@/components/page";
import { SavedSermons } from "@/components/saved-sermons";

export const metadata = {
  title: "Saved sermons",
  robots: { index: false },
};

export default async function SavedSermonsPage() {
  await auth.protect();

  return (
    <PageMain width="wide" className="space-y-8">
      <PageTitle title="Saved sermons" intro="Only you can see this list." />
      <SavedSermons />
    </PageMain>
  );
}
