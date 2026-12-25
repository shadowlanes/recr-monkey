// The e2e errorBanner() helper finds it by p[role="alert"].
export default function ErrorBanner({ message, className = 'mb-4' }: { message: string | null; className?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className={`px-3 py-2 rounded-lg bg-danger-soft text-danger text-sm font-medium ${className}`}>
      {message}
    </p>
  );
}
