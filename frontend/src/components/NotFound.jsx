import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PublicShell } from './UI/PublicShell';

function NotFound() {
  const navigate = useNavigate();
  return (
    <PublicShell onHome={() => navigate('/')}>
      <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
        <p className="text-[13px] font-semibold text-ink-muted">Error 404</p>
        <h1 className="text-2xl md:text-3xl font-semibold tracking-tight">This page does not exist</h1>
        <p className="text-[15px] text-ink-muted">
          The link may be old or mistyped. Go back to the start and try again.
        </p>
        <Link
          to="/"
          className="mt-2 inline-flex items-center justify-center min-h-[44px] px-5 rounded-[10px] bg-brand hover:bg-brand-hover text-white text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
        >
          Go to the start page
        </Link>
      </div>
    </PublicShell>
  );
}

export default NotFound;
