/**
 * The lines the photo path shows, kept apart from the control that shows them.
 *
 * The library needs the waiting line to know whether its note is a status or
 * an alert, and the control that sets it is loaded lazily, so importing one
 * from the other would either pull the lazy module in eagerly or leave two
 * copies of a string to drift apart. Two copies is what there was: a drummer
 * would have heard the waiting line announced as an alert the day they did.
 */

/** Shown while the reader works, in place of the library's note. */
export const READING_LINE = "Reading your sheet. This can take a minute.";
