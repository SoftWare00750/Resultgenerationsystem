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

export default function ParentBillsPage() {
  const [bills, setBills] = useState<Bill[]>([]);
  const [loading, setLoading] = useState(true);
  const [wardFilter, setWardFilter] = useState("all");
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

  // Only wards that have at least one bill are offered as a filter.
  const wards = useMemo(() => {
    const map = new Map<string, { id: string; name: string; class: string }>();
    bills.forEach((b) => b.wards?.forEach((w) => map.set(w.id, w)));
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [bills]);

  const shown = bills.filter(
    (b) => wardFilter === "all" || b.wards?.some((w) => w.id === wardFilter)
  );

  return (
    <DashboardLayout role="parent">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold">School Bills</h1>
            <p className="text-muted-foreground">
              Fees the school has issued for your children’s classes
            </p>
          </div>
          <div className="flex gap-2">
            {wards.length > 1 && (
              <Select value={wardFilter} onValueChange={setWardFilter}>
                <SelectTrigger className="w-[180px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All wards</SelectItem>
                  {wards.map((w) => (
                    <SelectItem key={w.id} value={w.id}>
                      {w.name}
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
                ? "When the school publishes a bill for your child’s class, it will appear here."
                : "No bills for this ward."
            }
          />
        ) : (
          <div className="space-y-3">
            {shown.map((bill) => (
              <BillCard key={bill.$id} bill={bill} onOpen={setSelected} showWards />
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
