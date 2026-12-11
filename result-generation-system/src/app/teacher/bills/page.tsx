"use client";

import { useEffect, useMemo, useState } from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EmptyState } from "@/components/shared/EmptyState";
import { LoadingSpinner } from "@/components/shared/LoadingSpinner";
import { BillCard } from "@/components/bills/BillCard";
import { BillDetailDialog } from "@/components/bills/BillDetailDialog";
import { billsService } from "@/lib/services/bills";
import { toast } from "sonner";
import { Receipt, RefreshCw } from "lucide-react";
import { Bill } from "@/lib/types";

export default function TeacherBillsPage() {
  const [bills, setBills] = useState<Bill[]>([]);
  const [loading, setLoading] = useState(true);
  const [classFilter, setClassFilter] = useState("all");
  const [selected, setSelected] = useState<Bill | null>(null);

  const fetchData = async () => {
    setLoading(true);
    try {
      setBills(await billsService.getBills());
    } catch (err: any) {
      toast.error(err?.message || "Failed to load bills");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // The API only returns the classes assigned to this teacher, so this is
  // exactly the teacher's own class list (for the bills that exist).
  const myClasses = useMemo(
    () => [...new Set(bills.flatMap((b) => b.classes))].sort(),
    [bills]
  );
  const shown = bills.filter((b) => classFilter === "all" || b.classes.includes(classFilter));

  return (
    <DashboardLayout role="teacher">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold">Class Bills</h1>
            <p className="text-muted-foreground">
              Bills the school has issued for the classes assigned to you
            </p>
          </div>
          <div className="flex gap-2">
            {myClasses.length > 1 && (
              <Select value={classFilter} onValueChange={setClassFilter}>
                <SelectTrigger className="w-[160px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All my classes</SelectItem>
                  {myClasses.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <Button variant="outline" onClick={fetchData} disabled={loading}>
              <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
          </div>
        </div>

        {loading ? (
          <LoadingSpinner />
        ) : shown.length === 0 ? (
          <EmptyState
            icon={Receipt}
            title="No bills yet"
            description={
              bills.length === 0
                ? "When the school publishes a bill for one of your classes, it will appear here."
                : "No bills for this class."
            }
          />
        ) : (
          <div className="space-y-3">
            {shown.map((bill) => (
              <BillCard key={bill.$id} bill={bill} onOpen={setSelected} />
            ))}
          </div>
        )}
      </div>

      <BillDetailDialog
        bill={selected}
        open={!!selected}
        onOpenChange={(open) => !open && setSelected(null)}
      />
    </DashboardLayout>
  );
}
