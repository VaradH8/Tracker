"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { TaskDrawer } from "./TaskDrawer";
import { SectionErrorBoundary } from "./SectionErrorBoundary";
import { useToast } from "./Toast";
import { useAccounts } from "@/lib/account-store";
import { useTasks } from "@/lib/tasks-store";
import { taskIdFromSearch } from "@/lib/task-link";

/** Extra context for an open() call made from inside another drawer.
 *  `backLabel` turns the task drawer's close control into a labelled
 *  "Back" affordance, so the caller's own drawer — left mounted
 *  underneath — reads as the place you return to. */
export type OpenTaskOptions = { backLabel?: string };

type Ctx = {
  open: (id: number, opts?: OpenTaskOptions) => void;
  close: () => void;
};

const TaskDrawerCtx = createContext<Ctx | null>(null);

export function useTaskDrawer(): Ctx {
  const c = useContext(TaskDrawerCtx);
  if (!c) {
    return { open: () => {}, close: () => {} };
  }
  return c;
}

export function TaskDrawerProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState<{
    taskId: number;
    backLabel?: string;
  } | null>(null);

  // A shared task link (?task=142, see lib/task-link.ts) opens that task.
  // The id is read once on load and kept until someone is signed in: this
  // provider stays mounted through the redirect to /login and back, so the
  // link still works for a person who had to sign in first.
  const [linkedId, setLinkedId] = useState<number | null>(null);
  const { current } = useAccounts();
  const { refresh } = useTasks();
  const toast = useToast();
  const userId = current?.id ?? null;
  useEffect(() => {
    setLinkedId(taskIdFromSearch(window.location.search));
  }, []);
  useEffect(() => {
    if (linkedId == null || !userId) return;
    let cancelled = false;
    void (async () => {
      // Ask the server rather than the task list already in memory: right
      // after sign-in that list is still loading, and "not loaded yet"
      // must not be reported as "no access".
      const res = await fetch(`/api/tasks/${linkedId}`, { cache: "no-store" }).catch(
        () => null,
      );
      if (cancelled) return;
      if (!res?.ok) {
        setLinkedId(null);
        toast.show("That task doesn't exist, or you don't have access to it.", "error");
        return;
      }
      await refresh();
      if (cancelled) return;
      // Clearing the id last: it re-runs this effect, whose cleanup would
      // otherwise cancel the open.
      setOpen({ taskId: linkedId });
      setLinkedId(null);
    })();
    return () => {
      cancelled = true;
    };
    // toast is a new object each render; it must not restart the lookup.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkedId, userId, refresh]);

  return (
    <TaskDrawerCtx.Provider
      value={{
        open: (taskId, opts) => setOpen({ taskId, backLabel: opts?.backLabel }),
        close: () => setOpen(null),
      }}
    >
      {children}
      {open && (
        // A crash inside the drawer stays inside the drawer.
        <SectionErrorBoundary label="This task" resetKey={open.taskId} compact>
          <TaskDrawer
            taskId={open.taskId}
            backLabel={open.backLabel}
            onClose={() => setOpen(null)}
          />
        </SectionErrorBoundary>
      )}
    </TaskDrawerCtx.Provider>
  );
}
