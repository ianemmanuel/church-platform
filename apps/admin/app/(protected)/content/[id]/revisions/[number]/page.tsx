import { auth } from "@clerk/nextjs/server";
import type { RevisionDetail } from "@repo/types";
import { notFound } from "next/navigation";
import { Notice, Page, Unavailable } from "@/components/admin-ui";
import { SermonPreview } from "@/components/sermon-preview";
import { loadAdmin } from "@/lib/admin-data";
import { formatTime } from "@/lib/format";
import { formFromRevision } from "@/lib/revision";

export const metadata = { title: "Revision" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export default async function RevisionPage({
  params,
}: {
  params: Promise<{ id: string; number: string }>;
}) {
  await auth.protect();
  const { id, number } = await params;
  if (!UUID.test(id) || !/^[1-9][0-9]{0,6}$/.test(number)) notFound();
  const found = await loadAdmin<RevisionDetail>(
    `/v1/admin/content/messages/${id}/revisions/${number}`,
  );
  if (!found.ok) {
    if (found.status === 404) notFound();
    return (
      <Page title="Revision">
        <Unavailable status={found.status} code={found.code} />
      </Page>
    );
  }
  const revision = found.data;
  return (
    <Page
      title={`Revision ${revision.number}`}
      back={{ href: `/content/${id}/revisions`, label: "All revisions" }}
      intro={`Published ${formatTime(revision.publishedAt)}${revision.publishedByName === null ? "" : ` by ${revision.publishedByName}`}. Approved ${formatTime(revision.approvedAt)}${revision.approvedByName === null ? "" : ` by ${revision.approvedByName}`}.`}
    >
      <Notice tone={revision.isLive ? "info" : "warning"}>
        {revision.isLive
          ? "This revision is what the public site shows now. It is read-only."
          : "This is a historical revision, not what the public site shows. It is read-only."}
      </Notice>
      <SermonPreview
        form={formFromRevision(revision)}
        coverUrl={revision.cover?.url ?? null}
        author={revision.authorName}
      />
    </Page>
  );
}
