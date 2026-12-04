/**
 * The note above the attractions list when the server hid unverified places, or null
 * when nothing was hidden. Singular and plural in simple Hebrew.
 */
export function hiddenPlacesText(count: number): string | null {
  if (!Number.isInteger(count) || count <= 0) return null;
  if (count === 1) return 'הוסתר מקום אחד שלא עבר אימות (סגור או ללא נתונים מספיקים)';
  return `הוסתרו ${count} מקומות שלא עברו אימות (סגורים או ללא נתונים מספיקים)`;
}
