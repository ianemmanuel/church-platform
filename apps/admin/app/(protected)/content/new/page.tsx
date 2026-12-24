import { auth } from "@clerk/nextjs/server";
import type { MeResponse, TopicListResponse } from "@repo/types";
import { linkClass } from "@repo/ui/components/links";
import Link from "next/link";
import { Card, Page, Unavailable } from "@/components/admin-ui";
import { MessageEditor } from "@/components/message-editor";
import { loadAdmin } from "@/lib/admin-data";
import { supabasePublicConfig } from "@/lib/supabase-config";

export default async function NewMessagePage() {
  await auth.protect();
  const [me, topics] = await Promise.all([
    loadAdmin<MeResponse>("/v1/admin/me"),
    loadAdmin<TopicListResponse>("/v1/admin/content/topics"),
  ]);
  if (!topics.ok) {
    return (
      <Page title="New sermon">
        <Unavailable status={topics.status} code={topics.code} />
      </Page>
    );
  }
  // Presentation only: the API refuses creation without content.submit.
  if (!me.ok || !me.data.permissions.includes("content.submit")) {
    return (
      <Page title="New sermon">
        <Card title="Not available">
          <p className="text-sm text-muted-foreground">
            Your account cannot write sermons.{" "}
            <Link href="/content" className={linkClass}>
              Back to sermons
            </Link>
          </p>
        </Card>
      </Page>
    );
  }
  return (
    <Page
      title="New sermon"
      back={{ href: "/content", label: "All sermons" }}
      intro="Start a draft. Nothing is public until it is reviewed and published."
    >
      <MessageEditor
        initial={null}
        viewerId={me.data.userId}
        topicSuggestions={topics.data.topics.map((t) => t.name)}
        uploadsEnabled={uploadsConfigured()}
      />
    </Page>
  );
}

function uploadsConfigured(): boolean {
  return (
    supabasePublicConfig(
      process.env["NEXT_PUBLIC_SUPABASE_URL"],
      process.env["NEXT_PUBLIC_SUPABASE_ANON_KEY"],
    ) !== null
  );
}
