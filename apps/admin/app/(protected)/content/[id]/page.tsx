import { auth } from "@clerk/nextjs/server";
import type { MessageDetail, TopicListResponse } from "@repo/types";
import Link from "next/link";
import { Card, Page, Unavailable } from "@/components/admin-ui";
import { MessageEditor } from "@/components/message-editor";
import { loadAdmin } from "@/lib/admin-data";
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
  const [message, topics] = await Promise.all([
    loadAdmin<MessageDetail>(`/v1/admin/content/messages/${id}`),
    loadAdmin<TopicListResponse>("/v1/admin/content/topics"),
  ]);
  if (!message.ok) {
    return message.status === 404 ? (
      <Missing />
    ) : (
      <Page title="Message">
        <Unavailable status={message.status} code={message.code} />
      </Page>
    );
  }
  return (
    <Page title={message.data.title || "Untitled message"}>
      <p className="-mt-4 text-sm">
        <Link href="/content" className="underline underline-offset-4">
          ← All messages
        </Link>
      </p>
      <MessageEditor
        key={`${message.data.id}:${message.data.version}`}
        initial={message.data}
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
    <Page title="Message not found">
      <Card title="Not found">
        <p className="text-sm text-muted-foreground">
          This message does not exist, or you cannot see it.{" "}
          <Link href="/content" className="underline">
            Back to messages
          </Link>
        </p>
      </Card>
    </Page>
  );
}
