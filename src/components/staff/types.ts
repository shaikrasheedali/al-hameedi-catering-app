import type { OperationsData } from "@/lib/operations";

export type StaffData = OperationsData & { session: { name: string; username: string } };
export type StaffActions = {
  save: (resource: string, data: Record<string, unknown>, id?: number, extras?: Record<string, unknown>) => Promise<boolean>;
  destroy: (resource: string, id: number, label: string) => void;
  reload: () => Promise<void>;
  notify: (message: string) => void;
  openModule: (module: string) => void;
};
