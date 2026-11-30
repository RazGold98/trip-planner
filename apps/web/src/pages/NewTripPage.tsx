import { Link } from 'react-router-dom';
import './PlaceholderPage.css';

/** Placeholder until the trip planning form is built. */
export function NewTripPage() {
  return (
    <main className="placeholder-page" dir="rtl">
      <h1 className="placeholder-title">טופס תכנון טיול: בקרוב</h1>
      <Link to="/" className="placeholder-back">
        חזרה לטיולים שלי
      </Link>
    </main>
  );
}
