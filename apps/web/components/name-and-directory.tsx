"use client";

import type { DirectoryStatus } from "@repo/types";
import { linkClass } from "@repo/ui/components/links";
import Link from "next/link";
import { DirectoryListingControl } from "@/components/directory-listing";
import { DisplayName } from "@/components/display-name";
import { useMemberResource } from "@/lib/member-api";

const heading = "font-serif text-2xl font-medium tracking-tight sm:text-3xl";

/** The two settings share one state: the directory shows the display name. */
export function NameAndDirectory() {
  const { resource, reload, refresh, setData } =
    useMemberResource<DirectoryStatus>("/v1/public/directory/me");
  const listed = resource.status === "ready" && resource.data.listed;

  return (
    <>
      <section aria-labelledby="name" className="space-y-5">
        <h2 id="name" className={heading}>
          Your name
        </h2>
        <DisplayName listed={listed} onSaved={refresh} />
      </section>
      <section aria-labelledby="directory" className="space-y-5">
        <h2 id="directory" className={heading}>
          Member directory
        </h2>
        <DirectoryListingControl
          resource={resource}
          onRetry={reload}
          onChange={setData}
        />
        <p className="text-sm">
          <Link href="/account/directory" className={linkClass}>
            Browse the member directory
          </Link>
        </p>
      </section>
    </>
  );
}
