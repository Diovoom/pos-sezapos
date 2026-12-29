import { Button } from "@/components/ui/button";
import { AlertTriangle } from "lucide-react";

export function AdminQueryFailure({ label, retry }: { label: string; retry: () => unknown }) {
  return (
    <div role="alert" className="rounded-lg border border-destructive/30 bg-background p-4 text-sm">
      <div className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
        <div className="space-y-2">
          <p className="font-medium">Could not load {label}.</p>
          <p className="text-muted-foreground">The data is unavailable, not empty. Try again before taking action.</p>
          <Button size="sm" variant="outline" onClick={() => retry()}>Retry</Button>
        </div>
      </div>
    </div>
  );
}
