import { auth } from "@clerk/nextjs/server";
import type { MeResponse, MessageDetail, TopicListResponse } from "@repo/types";
import { Button } from "@repo/ui/components/button";
import { HistoryIcon } from "lucide-react";
import { linkClass } from "@repo/ui/components/links";
import Link from "next/link";
import { Card, Page, Unavailable } from "@/components/admin-ui";
import { MessageEditor } from "@/components/message-editor";
import { StatusBadge } from "@/components/status-badge";
import { loadAdmin } from "@/lib/admin-data";
import { ago } from "@/lib/format";
import { supabasePublicConfig } from "@/lib/supabase-config";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export default async function MessagePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await auth.protect();
  const { id } = await params;
  if (!UUID.test(id)) return <Missing />;
  const [message, topics, me] = await Promise.all([
    loadAdmin<MessageDetail>(`/v1/admin/content/messages/${id}`),
    loadAdmin<TopicListResponse>("/v1/admin/content/topics"),
    loadAdmin<MeResponse>("/v1/admin/me"),
  ]);
  if (!message.ok) {
    return message.status === 404 ? (
      <Missing />
    ) : (
      <Page title="Sermon">
        <Unavailable status={message.status} code={message.code} />
      </Page>
    );
  }
  return (
    <Page
      title={message.data.title || "Untitled sermon"}
      back={{ href: "/content", label: "All sermons" }}
      badge={<StatusBadge status={message.data.status} />}
      action={
        <Button asChild variant="outline">
          <Link href={`/content/${id}/revisions`} prefetch={false}>
            <HistoryIcon aria-hidden />
            Revision history
          </Link>
        </Button>
      }
      intro={`By ${message.data.author.name ?? "an unknown author"}, updated ${ago(message.data.updatedAt)}`}
    >
      <MessageEditor
        key={`${message.data.id}:${message.data.version}`}
        initial={message.data}
        viewerId={me.ok ? me.data.userId : null}
        topicSuggestions={
          topics.ok ? topics.data.topics.map((t) => t.name) : []
        }
        uploadsEnabled={
          supabasePublicConfig(
            process.env["NEXT_PUBLIC_SUPABASE_URL"],
            process.env["NEXT_PUBLIC_SUPABASE_ANON_KEY"],
          ) !== null
        }
      />
    </Page>
  );
}

function Missing() {
  return (
    <Page title="Sermon not found">
      <Card title="Not found">
        <p className="text-sm text-muted-foreground">
          This sermon does not exist, or you cannot see it.{" "}
          <Link href="/content" className={linkClass}>
            Back to sermons
          </Link>
        </p>
      </Card>
    </Page>
  );
}
