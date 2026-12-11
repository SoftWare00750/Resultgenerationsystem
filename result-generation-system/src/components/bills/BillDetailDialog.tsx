"use client";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Bill } from "@/lib/types";
import { formatDate, formatNaira } from "@/lib/utils";

export function BillStatusBadge({ published }: { published: boolean }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
        published ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"
      }`}
    >
      {published ? "Published" : "Draft"}
    </span>
  );
}

export function billPeriod(bill: Bill): string {
  return [bill.term ? `${bill.term} term` : null, bill.session].filter(Boolean).join(" · ");
}

interface BillDetailDialogProps {
  bill: Bill | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Admin sees draft/published status; parents and teachers only ever see published bills. */
  showStatus?: boolean;
}

export function BillDetailDialog({ bill, open, onOpenChange, showStatus }: BillDetailDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        {bill && (
          <>
            <DialogHeader>
              <div className="flex items-start justify-between gap-3 pr-6">
                <DialogTitle className="text-xl">{bill.title}</DialogTitle>
                {showStatus && <BillStatusBadge published={bill.published} />}
              </div>
              <DialogDescription>
                {billPeriod(bill) || "School bill"}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-5 text-sm">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-muted-foreground">For</span>
                  {bill.classes.map((c) => (
                    <span key={c} className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium">
                      {c}
                    </span>
                  ))}
                </div>
                {bill.wards && bill.wards.length > 0 && (
                  <p className="text-muted-foreground">
                    Applies to{" "}
                    <span className="font-medium text-foreground">
                      {bill.wards.map((w) => `${w.name} (${w.class})`).join(", ")}
                    </span>
                  </p>
                )}
              </div>

              {bill.description && <p className="whitespace-pre-wrap">{bill.description}</p>}

              <div className="rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Item</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {bill.items.map((it, i) => (
                      <TableRow key={`${it.name}-${i}`}>
                        <TableCell>{it.name}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {formatNaira(it.amount)}
                        </TableCell>
                      </TableRow>
                    ))}
                    <TableRow className="bg-muted/40 hover:bg-muted/40">
                      <TableCell className="font-semibold">Total</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {formatNaira(bill.totalAmount)}
                      </TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </div>

              {bill.dueDate && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Due date</span>
                  <span className="font-medium">{formatDate(bill.dueDate)}</span>
                </div>
              )}

              {bill.paymentInstructions && (
                <div className="space-y-1">
                  <p className="font-medium">How to pay</p>
                  <p className="whitespace-pre-wrap rounded-lg bg-muted/50 p-3">
                    {bill.paymentInstructions}
                  </p>
                </div>
              )}

              {bill.publishedAt && (
                <p className="text-xs text-muted-foreground">
                  Published {formatDate(bill.publishedAt)}
                </p>
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
