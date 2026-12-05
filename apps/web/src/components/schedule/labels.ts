/** "X פעילויות" with the Hebrew one/many forms. */
export function activitiesText(count: number): string {
  if (count === 0) return 'עוד אין פעילויות';
  return count === 1 ? 'פעילות אחת' : `${count} פעילויות`;
}
