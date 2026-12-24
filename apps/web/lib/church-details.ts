/**
 * THE CHURCH'S REAL-WORLD DETAILS. Fill these in; nothing else has to change.
 *
 * Every `null` or empty list is information the church has not supplied yet.
 * The site then says so plainly ("To be announced") and never shows an example
 * that could be mistaken for the truth. Do not enter guesses here.
 */
export interface ChurchDetails {
  /** e.g. { day: "Sunday", time: "10:00 to 11:30", name: "Worship service" } */
  serviceTimes: readonly { day: string; time: string; name: string }[];
  /** One entry per line of the postal address. */
  address: readonly string[] | null;
  /** An https link to the place on a map. */
  mapUrl: string | null;
  phone: string | null;
  email: string | null;
  /** The approved vision statement. */
  vision: string | null;
}

export const CHURCH_DETAILS: ChurchDetails = {
  serviceTimes: [],
  address: null,
  mapUrl: null,
  phone: null,
  email: null,
  vision: null,
};
