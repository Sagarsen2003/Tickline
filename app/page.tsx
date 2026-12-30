"use client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Dashboard from "../components/Dashboard";
import { useState } from "react";
export default function Page() {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: 1, staleTime: 2000, refetchOnWindowFocus: false },
        },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <Dashboard />
    </QueryClientProvider>
  );
}
