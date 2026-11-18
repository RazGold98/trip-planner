import { Link } from 'react-router-dom';

/** Placeholder login page. The form + AuthContext come in the next stage. */
export function LoginPage() {
  return (
    <main style={{ padding: 'var(--space-6)' }}>
      <h1>Login</h1>
      <p style={{ color: 'var(--color-text-muted)' }}>Login form: coming soon.</p>
      <Link to="/">Back home</Link>
    </main>
  );
}
