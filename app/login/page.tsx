import LoginPage from '../../components/LoginPage';

// Strict Server Component — no 'use client' here. LoginPage itself is the
// client boundary (form state, error display); this route just renders it.
// No props are passed across the boundary: LoginPage calls the loginUser
// Server Action directly rather than receiving it as a prop, and its
// dark/onToggleTheme props are optional with self-contained fallbacks,
// precisely so this Server Component never needs to supply them.
export default function LoginRoute() {
  return <LoginPage />;
}
