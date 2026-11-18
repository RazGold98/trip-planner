import { Link } from 'react-router-dom';

/** Placeholder home page (Stage 1.3a). */
export function HomePage() {
  return (
    <main style={{ padding: 'var(--space-6)' }}>
      <h1>Trip Planner</h1>
      <p style={{ color: 'var(--color-text-muted)' }}>Home: coming soon.</p>
      <Link to="/login">Go to login</Link>
    </main>
  );
}
