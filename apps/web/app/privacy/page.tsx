/**
 * What this application collects, written from what the code does (see
 * docs/privacy.md for the source of each statement). It is a DRAFT until the
 * church approves it: keep the notice, and do not add retention periods,
 * processors or legal promises nobody has decided.
 */
import { Alert, AlertDescription } from "@repo/ui/components/alert";
import { BRAND } from "@repo/ui/lib/brand";
import { CircleAlertIcon } from "lucide-react";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PageMain, PageTitle } from "@/components/page";
import { CHURCH_DETAILS } from "@/lib/church-details";
import { canonical } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Privacy",
  description: `What ${BRAND.name} collects on this site, and why.`,
  ...canonical("/privacy"),
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="font-serif text-2xl font-medium tracking-tight">
        {title}
      </h2>
      <div className="space-y-3 leading-relaxed text-muted-foreground [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5">
        {children}
      </div>
    </section>
  );
}

function Contact() {
  const { email, phone, address } = CHURCH_DETAILS;
  if (email === null && phone === null && address === null) {
    return (
      <p>
        The church has not yet published a contact for privacy questions. Until
        it does, please speak to a church leader.
      </p>
    );
  }
  return (
    <>
      <p>For questions or requests about your information, contact us:</p>
      <ul>
        {email !== null && (
          <li>
            <a className="underline" href={`mailto:${email}`}>
              {email}
            </a>
          </li>
        )}
        {phone !== null && <li>{phone}</li>}
        {address !== null && <li>{address.join(", ")}</li>}
      </ul>
    </>
  );
}

export default function PrivacyPage() {
  return (
    <PageMain className="space-y-10">
      <PageTitle title="Privacy" intro="What this site collects, and why." />
      <Alert role="note">
        <CircleAlertIcon aria-hidden />
        <AlertDescription>
          This is a draft. The church has not yet reviewed or approved it, and
          it has not had legal review.
        </AlertDescription>
      </Alert>

      <Section title="Reading without an account">
        <p>
          Sermons, reading plans and announcements can be read without signing
          in.
        </p>
      </Section>

      <Section title="Creating an account and signing in">
        <p>
          Accounts and sign-in are handled by Clerk, a separate service. Clerk
          receives what you enter to sign up, such as your name, email address
          and password, or details from Google or Apple if you choose one of
          those. It uses cookies to keep you signed in. This site does not
          receive or store your password.
        </p>
        <p>
          We keep a copy of your name, email address and account status, and an
          identifier Clerk gives your account, so that your notes, saved
          sermons, progress and comments belong to you.
        </p>
      </Section>

      <Section title="What you add as a member">
        <ul>
          <li>
            <strong>Study notes</strong> are private to your account. No page or
            staff tool shows them to anyone else. They are not end-to-end
            encrypted: the people who operate the database could technically
            read what is stored.
          </li>
          <li>
            <strong>Saved sermons</strong> are a list only your account can see.
            No page or staff tool shows it to anyone else.
          </li>
          <li>
            <strong>Member directory</strong> listing is off unless you turn it
            on. If you do, your display name, and nothing else, is shown to
            anyone signed in to this site. Anyone can create an account, and
            people may recognise the name from your public comments. You can
            remove yourself at any time.
          </li>
          <li>
            <strong>Reading plan progress</strong> records which plans you
            joined and which days you completed.
          </li>
          <li>
            <strong>Comments</strong> are public, with your display name. Church
            moderators can hide or remove them, and can stop an account from
            commenting. Reports you make about a comment are seen by moderators.
            When you delete a comment, its text is erased.
          </li>
        </ul>
      </Section>

      <Section title="Counting reads">
        <p>
          To see which sermons are read, we count views without using your
          account or a cookie. Your browser keeps a random identifier for one
          day, and we store a one-way fingerprint of it for each sermon so that
          one visit is counted once. These fingerprints are meant to be deleted
          after about two days. Only daily totals are kept beyond that.
        </p>
      </Section>

      <Section title="Technical records">
        <p>
          To keep the service working and secure, the servers log requests,
          including your network (IP) address and browser type. The counting of
          reads above leaves both out. How long these records are kept has not
          yet been decided.
        </p>
      </Section>

      <Section title="Images">
        <p>
          Only church staff can upload images. They are held in private storage
          with Supabase and shown through temporary links.
        </p>
      </Section>

      <Section title="Deleting your account">
        <p>
          You can ask for your account to be deleted, or delete it from your
          account settings where that option is offered. Your study notes, saved
          sermons, directory listing and reading progress are then erased, and
          your name and email address are removed from our records. Comments you
          posted remain, without your name, unless you delete them first. We
          keep the internal account record and Clerk&apos;s identifier so that
          the deletion stays in effect.
        </p>
      </Section>

      <Section title="Contact">
        <Contact />
      </Section>
    </PageMain>
  );
}
