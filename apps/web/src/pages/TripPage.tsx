import { Link } from 'react-router-dom';
import './PlaceholderPage.css';

/** Placeholder until the trip screen is built. */
export function TripPage() {
  return (
    <main className="placeholder-page" dir="rtl">
      <h1 className="placeholder-title">מסך טיול: בקרוב</h1>
      <Link to="/" className="placeholder-back">
        חזרה לטיולים שלי
      </Link>
    </main>
  );
}
