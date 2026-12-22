"use client";

import { createClient } from "@supabase/supabase-js";
import { Button } from "@repo/ui/components/button";
import { Spinner } from "@repo/ui/components/spinner";
import { ImageIcon, UploadIcon } from "lucide-react";
import Image from "next/image";
import { useRef, useState } from "react";
import {
  discardUploadAction,
  finishUploadAction,
  startUploadAction,
} from "@/app/(protected)/content/actions";
import { contentErrorMessage } from "@/lib/content-messages";
import { supabasePublicConfig } from "@/lib/supabase-config";

/** One client per page: a new one per upload triggers GoTrue duplicate warnings. */
type StorageClient = ReturnType<typeof createClient>;
let browserClient: { key: string; client: StorageClient } | null = null;
function storageClient(url: string, key: string): StorageClient {
  if (browserClient?.key !== `${url}|${key}`) {
    browserClient = {
      key: `${url}|${key}`,
      client: createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false },
      }),
    };
  }
  return browserClient.client;
}

const ACCEPT = "image/jpeg,image/png,image/webp";
const MAX_BYTES = 5 * 1024 * 1024;

export interface CoverValue {
  mediaId: string | null;
  previewUrl: string | null;
}

/**
 * Cover image picker. The file goes from THIS browser straight to Supabase
 * Storage; the API only authorizes the upload (one server-chosen path) and
 * verifies the result.
 *
 *   1. startUploadAction   → API records an intent, returns {bucket, path, token}
 *   2. uploadToSignedUrl   → browser → Supabase (bytes never touch the API)
 *   3. finishUploadAction  → API inspects the stored object, then trusts it
 *
 * Only the project URL and the publishable (anon) key are used here; the
 * service-role key is never available to this app.
 */
export function CoverUploader({
  value,
  onChange,
  enabled,
  disabled,
}: {
  value: CoverValue;
  onChange: (next: CoverValue) => void;
  /** False when NEXT_PUBLIC_SUPABASE_* are not configured. */
  enabled: boolean;
  disabled: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File) {
    setError(null);
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError(contentErrorMessage("UNSUPPORTED_TYPE"));
      return;
    }
    if (file.size > MAX_BYTES || file.size === 0) {
      setError(
        contentErrorMessage(file.size === 0 ? "BAD_SIZE" : "FILE_TOO_LARGE"),
      );
      return;
    }
    const config = supabasePublicConfig(
      process.env["NEXT_PUBLIC_SUPABASE_URL"],
      process.env["NEXT_PUBLIC_SUPABASE_ANON_KEY"],
    );
    if (!enabled || config === null) {
      setError(contentErrorMessage("STORAGE_NOT_CONFIGURED"));
      return;
    }

    setBusy(true);
    let uploadId: string | null = null;
    try {
      const started = await startUploadAction({
        contentType: file.type,
        fileName: file.name,
        size: file.size,
      });
      if (!started.ok) throw new Error(started.code);
      uploadId = started.data.uploadId;

      const storage = storageClient(config.url, config.key).storage.from(
        started.data.bucket,
      );
      const sent = await storage.uploadToSignedUrl(
        started.data.path,
        started.data.token,
        file,
        { contentType: started.data.contentType },
      );
      if (sent.error !== null) {
        // Diagnostics only: provider message and status, never the token.
        console.error(
          "Supabase upload refused:",
          sent.error.message,
          (sent.error as { statusCode?: string }).statusCode ?? "",
        );
        throw new Error("NOT_UPLOADED");
      }

      const finished = await finishUploadAction(started.data.uploadId);
      if (!finished.ok) throw new Error(finished.code);
      onChange({
        mediaId: finished.data.uploadId,
        previewUrl: finished.data.previewUrl,
      });
    } catch (caught) {
      const code =
        caught instanceof Error ? caught.message : "UNEXPECTED_ERROR";
      setError(contentErrorMessage(code));
      // Do not leave an authorized-but-unused upload behind.
      if (uploadId !== null) void discardUploadAction(uploadId);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="space-y-3">
      {value.previewUrl !== null ? (
        <div className="relative aspect-video overflow-hidden rounded-lg border bg-muted">
          {/* Signed storage URL (private bucket), so without the optimizer. */}
          <Image
            src={value.previewUrl}
            alt="Cover preview"
            fill
            unoptimized
            className="object-cover"
          />
        </div>
      ) : (
        <div className="flex aspect-video flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border-strong bg-muted/60 px-4 text-center text-sm text-muted-foreground">
          <ImageIcon aria-hidden strokeWidth={1.5} className="size-7" />
          {value.mediaId === null
            ? "No cover image. The site draws one from the title."
            : "A cover image is attached (preview unavailable)."}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={input}
          id="cover-file"
          type="file"
          accept={ACCEPT}
          aria-describedby="cover-help"
          className="peer sr-only"
          disabled={disabled || busy || !enabled}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (file) void upload(file);
          }}
        />
        <Button
          asChild
          variant="outline"
          className="cursor-pointer peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/50 peer-disabled:pointer-events-none peer-disabled:opacity-50"
        >
          <label htmlFor="cover-file">
            {busy ? <Spinner aria-hidden /> : <UploadIcon aria-hidden />}
            {busy
              ? "Uploading…"
              : value.mediaId === null
                ? "Choose cover image"
                : "Replace image"}
          </label>
        </Button>
        {value.mediaId !== null && (
          <Button
            type="button"
            variant="ghost"
            disabled={disabled || busy}
            onClick={() => onChange({ mediaId: null, previewUrl: null })}
          >
            Remove
          </Button>
        )}
      </div>
      <p id="cover-help" className="text-sm text-muted-foreground">
        {enabled
          ? "JPEG, PNG or WebP, up to 5 MB. Wide images (16:9) fit best."
          : "Image uploads are not configured for this environment."}
      </p>
      <p
        role="alert"
        className="text-sm font-medium text-destructive empty:hidden"
      >
        {error}
      </p>
    </div>
  );
}
