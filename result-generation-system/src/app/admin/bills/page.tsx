"use client";

import { useEffect, useMemo, useState } from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EmptyState } from "@/components/shared/EmptyState";
import {
  BillDetailDialog,
  BillStatusBadge,
  billPeriod,
} from "@/components/bills/BillDetailDialog";
import { billsService } from "@/lib/services/bills";
import { classesService } from "@/lib/services/classes";
import { sessionsService } from "@/lib/services/sessions";
import { toast } from "sonner";
import {
  Plus,
  Receipt,
  RefreshCw,
  Pencil,
  Eye,
  Trash2,
  Send,
  EyeOff,
  X,
} from "lucide-react";
import { Bill, BillItem, Class, Term } from "@/lib/types";
import { cn, formatDate, formatNaira } from "@/lib/utils";

const TERMS: Term[] = ["First", "Second", "Third"];

const textareaClass =
  "flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

/** Item rows keep the amount as a string so the input can be edited freely. */
interface ItemRow {
  name: string;
  amount: string;
}

interface FormState {
  title: string;
  description: string;
  term: Term | "";
  session: string;
  dueDate: string;
  paymentInstructions: string;
}

const emptyForm = (session = ""): FormState => ({
  title: "",
  description: "",
  term: "",
  session,
  dueDate: "",
  paymentInstructions: "",
});

const emptyItems = (): ItemRow[] => [{ name: "Tuition", amount: "" }];

type Pending =
  | { kind: "publish" | "unpublish" | "delete"; bill: Bill }
  | null;

export default function AdminBillsPage() {
  const [bills, setBills] = useState<Bill[]>([]);
  const [classes, setClasses] = useState<Class[]>([]);
  const [activeSession, setActiveSession] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);

  const [statusFilter, setStatusFilter] = useState("all");
  const [classFilter, setClassFilter] = useState("all");

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Bill | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [items, setItems] = useState<ItemRow[]>(emptyItems());
  const [classIds, setClassIds] = useState<string[]>([]);

  const [viewing, setViewing] = useState<Bill | null>(null);
  const [pending, setPending] = useState<Pending>(null);

  const fetchData = async () => {
    setLoading(true);
    // Load independently: a failed bills request must not hide the classes,
    // otherwise "Create Bill" is disabled for no visible reason.
    await Promise.all([
      billsService
        .getBills()
        .then(setBills)
        .catch((err: any) => toast.error(err?.message || "Failed to load bills")),
      classesService
        .getAllClasses()
        .then(setClasses)
        .catch((err: any) => toast.error(err?.message || "Failed to load classes")),
      sessionsService
        .getActiveSession()
        .then((session) => setActiveSession(session?.year ?? ""))
        .catch(() => {}),
    ]);
    setLoading(false);
  };

  useEffect(() => {
    fetchData();
  }, []);

  const total = useMemo(
    () => items.reduce((sum, it) => sum + (Number(it.amount) || 0), 0),
    [items]
  );

  const filtered = bills.filter((b) => {
    if (statusFilter === "published" && !b.published) return false;
    if (statusFilter === "draft" && b.published) return false;
    if (classFilter !== "all" && !b.classes.includes(classFilter)) return false;
    return true;
  });

  // ── dialog helpers ────────────────────────────────────────────────────────

  const resetForm = () => {
    setEditing(null);
    setForm(emptyForm(activeSession));
    setItems(emptyItems());
    setClassIds([]);
  };

  const openCreate = () => {
    resetForm();
    setDialogOpen(true);
  };

  const openEdit = (bill: Bill) => {
    setEditing(bill);
    setForm({
      title: bill.title,
      description: bill.description ?? "",
      term: bill.term ?? "",
      session: bill.session ?? "",
      dueDate: bill.dueDate ?? "",
      paymentInstructions: bill.paymentInstructions ?? "",
    });
    setItems(bill.items.map((it) => ({ name: it.name, amount: String(it.amount) })));
    // Bills store class names; the form works with class ids.
    setClassIds(classes.filter((c) => bill.classes.includes(c.name)).map((c) => c.$id));
    setDialogOpen(true);
  };

  const toggleClass = (id: string) =>
    setClassIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const updateItem = (index: number, patch: Partial<ItemRow>) =>
    setItems((prev) => prev.map((it, i) => (i === index ? { ...it, ...patch } : it)));

  const validate = (): BillItem[] | null => {
    if (!form.title.trim()) {
      toast.error("Enter a title for the bill");
      return null;
    }
    if (classIds.length === 0) {
      toast.error("Select at least one class");
      return null;
    }
    const cleaned: BillItem[] = [];
    for (const [i, it] of items.entries()) {
      const name = it.name.trim();
      const hasAmount = it.amount.trim() !== "";
      if (!name && !hasAmount) continue; // ignore fully blank rows
      const amount = Number(it.amount);
      if (!name) {
        toast.error(`Item ${i + 1} needs a name`);
        return null;
      }
      if (!hasAmount || !Number.isFinite(amount) || amount < 0) {
        toast.error(`Enter an amount for "${name}"`);
        return null;
      }
      cleaned.push({ name, amount });
    }
    if (cleaned.length === 0) {
      toast.error("Add at least one bill item");
      return null;
    }
    return cleaned;
  };

  const handleSave = async (publish: boolean) => {
    const cleaned = validate();
    if (!cleaned) return;
    setSaving(true);
    try {
      const payload = {
        title: form.title.trim(),
        description: form.description.trim(),
        term: form.term,
        session: form.session.trim(),
        dueDate: form.dueDate,
        paymentInstructions: form.paymentInstructions.trim(),
        items: cleaned,
        classIds,
      };
      if (editing) {
        await billsService.updateBill(editing.$id, publish ? { ...payload, published: true } : payload);
        toast.success(publish ? "Bill saved and published" : "Bill saved");
      } else {
        await billsService.createBill({ ...payload, published: publish });
        toast.success(publish ? "Bill published" : "Bill saved as draft");
      }
      setDialogOpen(false);
      resetForm();
      fetchData();
    } catch (err: any) {
      toast.error(err?.message || "Failed to save bill");
    } finally {
      setSaving(false);
    }
  };

  const runPending = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      if (pending.kind === "delete") {
        await billsService.deleteBill(pending.bill.$id);
        toast.success("Bill deleted");
      } else {
        const publish = pending.kind === "publish";
        await billsService.setPublished(pending.bill.$id, publish);
        toast.success(publish ? "Bill published" : "Bill unpublished");
      }
      setPending(null);
      fetchData();
    } catch (err: any) {
      toast.error(err?.message || "Action failed");
    } finally {
      setBusy(false);
    }
  };

  const audience = (bill: Bill) => bill.classes.join(", ");

  return (
    <DashboardLayout role="admin">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
              <Receipt className="h-6 w-6" />
              Bills
            </h1>
            <p className="text-muted-foreground text-sm mt-1">
              Create fee bills for your classes. Parents and class teachers can see a bill once you
              publish it.
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={fetchData} disabled={loading}>
              <RefreshCw className={cn("mr-2 h-4 w-4", loading && "animate-spin")} />
              Refresh
            </Button>
            <Button onClick={openCreate} disabled={classes.length === 0}>
              <Plus className="mr-2 h-4 w-4" /> Create Bill
            </Button>
          </div>
        </div>

        {!loading && classes.length === 0 && (
          <Card>
            <CardContent className="py-4 text-sm text-muted-foreground">
              You need at least one class before you can create a bill. Add classes under{" "}
              <span className="font-medium text-foreground">Classes</span>.
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <CardTitle>All Bills</CardTitle>
                <CardDescription>
                  {filtered.length} bill{filtered.length !== 1 ? "s" : ""} shown
                </CardDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger className="w-[140px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All statuses</SelectItem>
                    <SelectItem value="published">Published</SelectItem>
                    <SelectItem value="draft">Drafts</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={classFilter} onValueChange={setClassFilter}>
                  <SelectTrigger className="w-[160px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All classes</SelectItem>
                    {classes.map((c) => (
                      <SelectItem key={c.$id} value={c.name}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {loading ? (
              <div className="flex justify-center py-12">
                <RefreshCw className="h-6 w-6 animate-spin text-muted-foreground" />
              </div>
            ) : bills.length === 0 ? (
              <EmptyState
                icon={Receipt}
                title="No bills yet"
                description="Create a bill for one or more classes. It stays a draft until you publish it."
                action={classes.length ? { label: "Create Bill", onClick: openCreate } : undefined}
              />
            ) : filtered.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">
                No bills match these filters.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Bill</TableHead>
                    <TableHead>Classes</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead>Due</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((bill) => (
                    <TableRow key={bill.$id}>
                      <TableCell>
                        <p className="font-medium">{bill.title}</p>
                        {billPeriod(bill) && (
                          <p className="text-xs text-muted-foreground">{billPeriod(bill)}</p>
                        )}
                      </TableCell>
                      <TableCell className="max-w-[220px]">
                        <p className="truncate" title={audience(bill)}>
                          {audience(bill)}
                        </p>
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums">
                        {formatNaira(bill.totalAmount)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {bill.dueDate ? formatDate(bill.dueDate, "PP") : "—"}
                      </TableCell>
                      <TableCell>
                        <BillStatusBadge published={bill.published} />
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            title="View"
                            aria-label={`View ${bill.title}`}
                            onClick={() => setViewing(bill)}
                          >
                            <Eye className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Edit"
                            aria-label={`Edit ${bill.title}`}
                            onClick={() => openEdit(bill)}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            title={bill.published ? "Unpublish" : "Publish"}
                            aria-label={`${bill.published ? "Unpublish" : "Publish"} ${bill.title}`}
                            onClick={() =>
                              setPending({ kind: bill.published ? "unpublish" : "publish", bill })
                            }
                          >
                            {bill.published ? (
                              <EyeOff className="h-4 w-4" />
                            ) : (
                              <Send className="h-4 w-4" />
                            )}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Delete"
                            aria-label={`Delete ${bill.title}`}
                            onClick={() => setPending({ kind: "delete", bill })}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Create / edit */}
      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) resetForm();
        }}
      >
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit bill" : "Create bill"}</DialogTitle>
            <DialogDescription>
              {editing?.published
                ? "This bill is published. Changes are visible to parents and teachers as soon as you save."
                : "Pick the classes this bill is for, then list what it covers."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 py-2">
            <div className="space-y-2">
              <Label htmlFor="bill-title">Title *</Label>
              <Input
                id="bill-title"
                placeholder="e.g. Third Term School Fees"
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Classes *</Label>
                <div className="flex gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setClassIds(classes.map((c) => c.$id))}
                  >
                    Select all
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setClassIds([])}
                    disabled={classIds.length === 0}
                  >
                    Clear
                  </Button>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 rounded-md border bg-muted/30 p-2">
                {classes.map((c) => {
                  const on = classIds.includes(c.$id);
                  return (
                    <button
                      key={c.$id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleClass(c.$id)}
                      className={cn(
                        "rounded-full border px-3 py-1.5 text-sm font-medium transition-colors touch-manipulation",
                        on
                          ? "border-primary bg-primary text-primary-foreground"
                          : "bg-background text-muted-foreground hover:bg-muted hover:text-foreground"
                      )}
                    >
                      {c.name}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground">
                {classIds.length === 0
                  ? "Parents with a pupil in a selected class will see this bill."
                  : `${classIds.length} class${classIds.length !== 1 ? "es" : ""} selected`}
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-2">
                <Label>Term</Label>
                <Select
                  value={form.term || "none"}
                  onValueChange={(v) =>
                    setForm((f) => ({ ...f, term: v === "none" ? "" : (v as Term) }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Not specified</SelectItem>
                    {TERMS.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t} term
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="bill-session">Session</Label>
                <Input
                  id="bill-session"
                  placeholder="2025/2026"
                  value={form.session}
                  onChange={(e) => setForm((f) => ({ ...f, session: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="bill-due">Due date</Label>
                <Input
                  id="bill-due"
                  type="date"
                  value={form.dueDate}
                  onChange={(e) => setForm((f) => ({ ...f, dueDate: e.target.value }))}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label>Bill items *</Label>
              <div className="space-y-2">
                {items.map((it, i) => (
                  <div key={i} className="flex gap-2">
                    <Input
                      aria-label={`Item ${i + 1} name`}
                      placeholder="Item (e.g. Tuition)"
                      value={it.name}
                      onChange={(e) => updateItem(i, { name: e.target.value })}
                    />
                    <Input
                      aria-label={`Item ${i + 1} amount`}
                      className="w-36 shrink-0"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      placeholder="Amount (₦)"
                      value={it.amount}
                      onChange={(e) => updateItem(i, { amount: e.target.value })}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove item ${i + 1}`}
                      disabled={items.length === 1}
                      onClick={() => setItems((prev) => prev.filter((_, idx) => idx !== i))}
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setItems((prev) => [...prev, { name: "", amount: "" }])}
                >
                  <Plus className="mr-1.5 h-3.5 w-3.5" /> Add item
                </Button>
                <p className="text-sm">
                  <span className="text-muted-foreground">Total </span>
                  <span className="font-semibold tabular-nums">{formatNaira(total)}</span>
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="bill-desc">Note to parents</Label>
              <textarea
                id="bill-desc"
                className={textareaClass}
                placeholder="Optional. Anything parents should know about this bill."
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="bill-pay">How to pay</Label>
              <textarea
                id="bill-pay"
                className={textareaClass}
                placeholder="Optional. e.g. bank name, account number, or ‘pay at the bursar’s office’."
                value={form.paymentInstructions}
                onChange={(e) => setForm((f) => ({ ...f, paymentInstructions: e.target.value }))}
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            {editing ? (
              <>
                <Button
                  type="button"
                  variant={editing.published ? "default" : "outline"}
                  disabled={saving}
                  onClick={() => handleSave(false)}
                >
                  {saving ? "Saving…" : "Save changes"}
                </Button>
                {!editing.published && (
                  <Button type="button" disabled={saving} onClick={() => handleSave(true)}>
                    Save &amp; publish
                  </Button>
                )}
              </>
            ) : (
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={saving}
                  onClick={() => handleSave(false)}
                >
                  Save as draft
                </Button>
                <Button type="button" disabled={saving} onClick={() => handleSave(true)}>
                  {saving ? "Saving…" : "Publish"}
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <BillDetailDialog
        bill={viewing}
        open={!!viewing}
        onOpenChange={(open) => !open && setViewing(null)}
        showStatus
      />

      {/* Publish / unpublish / delete confirmation */}
      <AlertDialog open={!!pending} onOpenChange={(open) => !open && !busy && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pending?.kind === "publish" && "Publish this bill?"}
              {pending?.kind === "unpublish" && "Unpublish this bill?"}
              {pending?.kind === "delete" && "Delete this bill?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pending?.kind === "publish" &&
                `Parents of pupils in ${pending.bill.classes.join(", ")} and those classes' teachers will be able to see “${pending.bill.title}”.`}
              {pending?.kind === "unpublish" &&
                `“${pending.bill.title}” will be hidden from parents and teachers. You can publish it again later.`}
              {pending?.kind === "delete" &&
                `“${pending.bill.title}” will be permanently deleted${
                  pending.bill.published ? " and removed from what parents and teachers can see" : ""
                }. This can’t be undone.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(e) => {
                e.preventDefault();
                runPending();
              }}
              className={
                pending?.kind === "delete"
                  ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  : undefined
              }
            >
              {busy
                ? "Working…"
                : pending?.kind === "publish"
                ? "Publish"
                : pending?.kind === "unpublish"
                ? "Unpublish"
                : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DashboardLayout>
  );
}
