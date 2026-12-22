import { auth } from "@clerk/nextjs/server";
import { AnnouncementEditor } from "@/components/announcement-editor";
import { Page } from "@/components/admin-ui";

export default async function NewAnnouncementPage() {
  await auth.protect();
  // The API refuses creation without announcements.manage.
  return (
    <Page
      title="New announcement"
      back={{ href: "/announcements", label: "All announcements" }}
      intro="Start a draft. Nothing is public until it is published."
    >
      <AnnouncementEditor initial={null} />
    </Page>
  );
}
