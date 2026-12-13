/** The edit page's (TripForm, /trips/:id/edit) pure helpers. */
import type { CreateTripBody, UpdateTripBody } from '../api/trips';

/** "2026-12-01T00:00:00.000Z" -> "2026-12-01" for <input type="date">. */
export function toDateInput(iso: string): string {
  return iso.slice(0, 10);
}

/**
 * PATCH body from the create body: optional fields the user emptied are sent as ""
 * so the server removes them, and a typed (not picked) hotel clears googlePlaceId.
 */
export function toUpdateBody(body: CreateTripBody, destinationUnchanged = false): UpdateTripBody {
  const update: UpdateTripBody = { ...body };
  if (destinationUnchanged) {
    // Not sent: a destinationCity without its place id would clear the canonical fields.
    delete update.destinationCity;
    delete update.destinationCountry;
  }
  return {
    ...update,
    hotelAddress: body.hotelAddress ?? '',
    notes: body.notes ?? '',
    googlePlaceId: body.googlePlaceId ?? '',
    arrivalTime: body.arrivalTime ?? '',
    departureTime: body.departureTime ?? '',
  };
}
