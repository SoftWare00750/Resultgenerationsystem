"use client";

import { Card, CardContent } from "@/components/ui/card";
import { Bill } from "@/lib/types";
import { formatDate, formatNaira } from "@/lib/utils";
import { billPeriod } from "./BillDetailDialog";
import { CalendarClock, ChevronRight } from "lucide-react";

interface BillCardProps {
  bill: Bill;
  onOpen: (bill: Bill) => void;
  /** Parent view: show which wards the bill applies to instead of class names. */
  showWards?: boolean;
}

export function BillCard({ bill, onOpen, showWards }: BillCardProps) {
  const audience =
    showWards && bill.wards?.length
      ? bill.wards.map((w) => `${w.name} (${w.class})`).join(", ")
      : bill.classes.join(", ");

  return (
    <button
      type="button"
      onClick={() => onOpen(bill)}
      className="block w-full text-left rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch-manipulation"
    >
      <Card className="transition-colors hover:bg-muted/40">
        <CardContent className="flex items-center gap-4 p-4">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold truncate">{bill.title}</p>
            <p className="text-sm text-muted-foreground truncate">{audience}</p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              {billPeriod(bill) && <span>{billPeriod(bill)}</span>}
              {bill.dueDate && (
                <span className="inline-flex items-center gap-1">
                  <CalendarClock className="h-3.5 w-3.5" />
                  Due {formatDate(bill.dueDate, "PP")}
                </span>
              )}
            </div>
          </div>
          <div className="text-right shrink-0">
            <p className="text-lg font-bold tabular-nums">{formatNaira(bill.totalAmount)}</p>
            <p className="text-xs text-muted-foreground">
              {bill.items.length} item{bill.items.length !== 1 ? "s" : ""}
            </p>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
        </CardContent>
      </Card>
    </button>
  );
}
