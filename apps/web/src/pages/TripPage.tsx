import { Link } from 'react-router-dom';
import { AppHeader } from '../components/AppHeader';
import './PlaceholderPage.css';

/** Placeholder until the trip screen is built. */
export function TripPage() {
  return (
    <>
      <AppHeader />
      <main className="page placeholder-page" dir="rtl">
        <section className="card placeholder-card">
          <h1 className="placeholder-title">מסך טיול: בקרוב</h1>
          <Link to="/" className="btn btn-secondary placeholder-back">
            חזרה לטיולים שלי
          </Link>
        </section>
      </main>
    </>
  );
}
