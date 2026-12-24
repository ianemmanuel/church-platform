import { linkClass } from "@repo/ui/components/links";
import { cn } from "@repo/ui/lib/utils";
import { ClockIcon, MapPinIcon, MessageCircleIcon } from "lucide-react";
import type { ReactNode } from "react";
import { CHURCH_DETAILS, type ChurchDetails } from "@/lib/church-details";

/**
 * Stands where a detail the church has not supplied will go. Search the code
 * or the page for `data-placeholder` to find every one that is left.
 */
export function ToBeAnnounced({ children }: { children: ReactNode }) {
  return (
    <p
      data-placeholder
      className="text-sm leading-relaxed text-muted-foreground"
    >
      <span className="mb-1.5 block w-fit rounded-full border border-dashed border-border-strong px-2.5 py-0.5 text-xs font-medium text-gold-strong">
        To be announced
      </span>
      {children}
    </p>
  );
}

function InfoCard({
  icon,
  title,
  heading: Heading,
  children,
}: {
  icon: ReactNode;
  title: string;
  heading: "h2" | "h3";
  children: ReactNode;
}) {
  return (
    <li className="flex gap-4 rounded-xl border bg-card p-5 shadow-resting sm:p-6 md:flex-col">
      <span
        aria-hidden
        className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-ivory-deep text-gold-strong [&_svg]:size-5"
      >
        {icon}
      </span>
      <div className="min-w-0 space-y-2">
        <Heading className="font-semibold tracking-tight">{title}</Heading>
        {children}
      </div>
    </li>
  );
}

/** Service times, place and contact: real details, or an honest gap. */
export function ChurchInfo({
  heading = "h3",
  className,
  details = CHURCH_DETAILS,
}: {
  heading?: "h2" | "h3";
  className?: string;
  details?: ChurchDetails;
}) {
  const { serviceTimes, address, mapUrl, phone, email } = details;
  return (
    <ul className={cn("grid gap-4 md:grid-cols-3 md:gap-5", className)}>
      <InfoCard icon={<ClockIcon />} title="Service times" heading={heading}>
        {serviceTimes.length > 0 ? (
          <ul className="space-y-1.5 text-sm">
            {serviceTimes.map((service) => (
              <li key={`${service.day} ${service.time} ${service.name}`}>
                <span className="block font-medium">{service.name}</span>
                <span className="text-muted-foreground">
                  {service.day}, {service.time}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <ToBeAnnounced>
            The days and times we meet will be listed here.
          </ToBeAnnounced>
        )}
      </InfoCard>
      <InfoCard icon={<MapPinIcon />} title="Where we meet" heading={heading}>
        {address !== null ? (
          <>
            <address className="text-sm leading-relaxed text-muted-foreground not-italic">
              {address.map((line) => (
                <span key={line} className="block">
                  {line}
                </span>
              ))}
            </address>
            {mapUrl !== null && (
              <a
                href={mapUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(
                  linkClass,
                  "inline-flex min-h-11 items-center text-sm md:min-h-9",
                )}
              >
                Get directions
              </a>
            )}
          </>
        ) : (
          <ToBeAnnounced>
            Our address and directions will be listed here.
          </ToBeAnnounced>
        )}
      </InfoCard>
      <InfoCard
        icon={<MessageCircleIcon />}
        title="Contact us"
        heading={heading}
      >
        {phone !== null || email !== null ? (
          <ul className="text-sm">
            {phone !== null && (
              <li>
                <a
                  href={`tel:${phone.replace(/[^+\d]/g, "")}`}
                  className={cn(
                    linkClass,
                    "inline-flex min-h-11 items-center md:min-h-8",
                  )}
                >
                  {phone}
                </a>
              </li>
            )}
            {email !== null && (
              <li>
                <a
                  href={`mailto:${email}`}
                  className={cn(
                    linkClass,
                    "inline-flex min-h-11 items-center break-all md:min-h-8",
                  )}
                >
                  {email}
                </a>
              </li>
            )}
          </ul>
        ) : (
          <ToBeAnnounced>
            Our phone number and email address will be listed here.
          </ToBeAnnounced>
        )}
      </InfoCard>
    </ul>
  );
}
