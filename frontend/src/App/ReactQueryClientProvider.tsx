import React, { type ReactNode } from 'react';
// eslint-disable-next-line import/no-unresolved
import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
// eslint-disable-next-line import/no-unresolved
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from '@/_helpers/queryClient';

export default function ReactQueryClientProvider({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      {children}
      <ReactQueryDevtools initialIsOpen={false} />
    </QueryClientProvider>
  );
}
