import React from 'react';
import { cva } from 'class-variance-authority';
import { cn } from '@/utils/cn';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium transition-colors',
  {
    variants: {
      variant: {
        default: 'border-blue-500/30 bg-blue-500/15 text-blue-300',
        cyan: 'border-cyan-500/30 bg-cyan-500/15 text-cyan-300',
        high: 'border-red-500/35 bg-red-500/15 text-red-400',
        medium: 'border-amber-500/35 bg-amber-500/15 text-amber-300',
        low: 'border-emerald-500/35 bg-emerald-500/15 text-emerald-400',
        neutral: 'border-slate-700 bg-slate-800/80 text-slate-300',
        demo: 'border-cyan-500/35 bg-cyan-500/10 text-cyan-300',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

export function Badge({ className, variant, ...props }) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
