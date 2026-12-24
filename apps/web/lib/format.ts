/** Date formats shared by server pages and browser components. */
const dateFormat = new Intl.DateTimeFormat("en", {
  dateStyle: "long",
  timeZone: "UTC",
});
export const formatDate = (iso: string): string =>
  dateFormat.format(new Date(iso));

const shortDateFormat = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeZone: "UTC",
});
export const formatShortDate = (iso: string): string =>
  shortDateFormat.format(new Date(iso));
