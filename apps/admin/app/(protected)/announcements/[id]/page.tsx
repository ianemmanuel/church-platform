import { auth } from "@clerk/nextjs/server";
import type { AdminAnnouncement } from "@repo/types";
import { notFound } from "next/navigation";
import { AnnouncementEditor } from "@/components/announcement-editor";
import { Page, Unavailable } from "@/components/admin-ui";
import { StatusBadge } from "@/components/status-badge";
import { loadAdmin } from "@/lib/admin-data";

export default async function EditAnnouncementPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await auth.protect();
  const id = encodeURIComponent((await params).id);
  const item = await loadAdmin<AdminAnnouncement>(
    `/v1/admin/announcements/${id}`,
  );
  if (!item.ok && item.status === 404) notFound();

  return (
    <Page
      title={item.ok ? item.data.title : "Announcement"}
      back={{ href: "/announcements", label: "All announcements" }}
      badge={item.ok && <StatusBadge status={item.data.status} />}
    >
      {item.ok ? (
        <AnnouncementEditor initial={item.data} />
      ) : (
        <Unavailable status={item.status} code={item.code} />
      )}
    </Page>
  );
}
