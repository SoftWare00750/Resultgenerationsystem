"use client";

import { useEffect, useState } from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { resultsService } from "@/lib/services/results";
import { hydrateResultForPdf } from "@/lib/services/result-stats";
import { downloadResultPDF } from "@/lib/services/pdf-generator";
import { toast } from "sonner";
import { RefreshCw, FileText, Download, MessageSquare } from "lucide-react";
import { Result } from "@/lib/types";
import { formatDate, getOrdinalSuffix } from "@/lib/utils";
import { EmptyState } from "@/components/shared/EmptyState";

export default function AdminResultsPage() {
  const [results, setResults] = useState<Result[]>([]);
  const [filteredResults, setFilteredResults] = useState<Result[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterClass, setFilterClass] = useState("all");
  const [filterTerm, setFilterTerm] = useState("all");
  const [downloading, setDownloading] = useState<string | null>(null);
  const [commentFor, setCommentFor] = useState<Result | null>(null);
  const [commentText, setCommentText] = useState("");
  const [savingComment, setSavingComment] = useState(false);

  const fetchResults = async () => {
    setLoading(true);
    try {
      const allResults = await resultsService.getAllResults();
      setResults(allResults);
      setFilteredResults(allResults);
    } catch {
      toast.error("Failed to fetch results");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchResults();
  }, []);

  useEffect(() => {
    let filtered = results;
    if (filterClass !== "all") filtered = filtered.filter((r) => r.class === filterClass);
    if (filterTerm !== "all")  filtered = filtered.filter((r) => r.term  === filterTerm);
    setFilteredResults(filtered);
  }, [filterClass, filterTerm, results]);

  const handleDownload = async (result: Result) => {
    setDownloading(result.$id);
    try {
      const hydrated = await hydrateResultForPdf(result);
      await downloadResultPDF(hydrated);
      toast.success("PDF downloaded");
    } catch (e: any) {
      console.error("PDF error:", e);
      toast.error(e?.message || "Failed to generate PDF");
    } finally {
      setDownloading(null);
    }
  };

  const openComment = (result: Result) => {
    setCommentFor(result);
    setCommentText(result.principalComment || "");
  };

  const saveComment = async () => {
    if (!commentFor) return;
    setSavingComment(true);
    try {
      const updated = await resultsService.updateResult(commentFor.$id, {
        principalComment: commentText.trim(),
      });
      setResults((prev) =>
        prev.map((r) =>
          r.$id === commentFor.$id ? { ...r, principalComment: updated.principalComment ?? commentText.trim() } : r
        )
      );
      toast.success("Head teacher's comment saved");
      setCommentFor(null);
    } catch (e: any) {
      toast.error(e?.message || "Failed to save comment");
    } finally {
      setSavingComment(false);
    }
  };

  const uniqueClasses = [...new Set(results.map((r) => r.class))];

  return (
    <DashboardLayout role="admin">
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold">All Results</h1>
            <p className="text-muted-foreground">Monitor and manage student results</p>
          </div>
          <Button onClick={fetchResults} variant="outline" disabled={loading}>
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle>Results Overview</CardTitle>
                <CardDescription>
                  {filteredResults.length} result{filteredResults.length !== 1 ? "s" : ""} found
                </CardDescription>
              </div>
              <div className="flex gap-2">
                <Select value={filterClass} onValueChange={setFilterClass}>
                  <SelectTrigger className="w-[180px]">
                    <SelectValue placeholder="Filter by class" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Classes</SelectItem>
                    {uniqueClasses.map((cls) => (
                      <SelectItem key={cls} value={cls}>{cls}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={filterTerm} onValueChange={setFilterTerm}>
                  <SelectTrigger className="w-[180px]">
                    <SelectValue placeholder="Filter by term" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Terms</SelectItem>
                    <SelectItem value="First">First Term</SelectItem>
                    <SelectItem value="Second">Second Term</SelectItem>
                    <SelectItem value="Third">Third Term</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="flex justify-center py-8">
                <RefreshCw className="h-6 w-6 animate-spin" />
              </div>
            ) : filteredResults.length === 0 ? (
              <EmptyState
                icon={FileText}
                title="No results found"
                description="No results match your current filters"
              />
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Student</TableHead>
                      <TableHead>Admission No.</TableHead>
                      <TableHead>Class</TableHead>
                      <TableHead>Term</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Average</TableHead>
                      <TableHead>Grade</TableHead>
                      <TableHead>Position</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead className="text-right">PDF</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredResults.map((result) => (
                      <TableRow key={result.$id}>
                        <TableCell className="font-medium">{result.studentName}</TableCell>
                        <TableCell>{result.admissionNumber}</TableCell>
                        <TableCell>{result.class}</TableCell>
                        <TableCell>{result.term}</TableCell>
                        <TableCell>{result.resultType}</TableCell>
                        <TableCell>{result.averageScore != null ? `${result.averageScore.toFixed(2)}%` : '—'}</TableCell>
                        <TableCell>
                          <span className="inline-flex items-center rounded-full px-2 py-1 text-xs font-medium bg-primary/10 text-primary">
                            {result.overallGrade || (result.subjects?.length ? '—' : 'Checklist')}
                          </span>
                        </TableCell>
                        <TableCell>
                          {result.position ? getOrdinalSuffix(result.position) : "N/A"}
                        </TableCell>
                        <TableCell>
                          <span
                            className={`inline-flex items-center rounded-full px-2 py-1 text-xs font-medium ${
                              result.published
                                ? "bg-green-100 text-green-700"
                                : "bg-yellow-100 text-yellow-700"
                            }`}
                          >
                            {result.published ? "Published" : "Draft"}
                          </span>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {formatDate(result.createdAt, "PP")}
                        </TableCell>
                        <TableCell className="text-right whitespace-nowrap">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => openComment(result)}
                            title={result.principalComment ? "Edit head teacher's comment" : "Add head teacher's comment"}
                          >
                            <MessageSquare
                              className={`h-4 w-4 ${result.principalComment ? "text-primary" : ""}`}
                            />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleDownload(result)}
                            disabled={downloading === result.$id}
                            title="Download PDF"
                          >
                            {downloading === result.$id ? (
                              <RefreshCw className="h-4 w-4 animate-spin" />
                            ) : (
                              <Download className="h-4 w-4" />
                            )}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
      <Dialog open={!!commentFor} onOpenChange={(o) => { if (!o && !savingComment) setCommentFor(null); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Head Teacher&apos;s Comment</DialogTitle>
            <DialogDescription>
              {commentFor
                ? `${commentFor.studentName} · ${commentFor.class} · ${commentFor.term} Term · ${commentFor.resultType}`
                : ""}
            </DialogDescription>
          </DialogHeader>

          {commentFor?.teacherComment && (
            <div className="rounded-md border bg-muted/40 p-3 text-sm">
              <p className="mb-1 text-xs font-semibold uppercase text-muted-foreground">Class teacher&apos;s comment</p>
              <p>{commentFor.teacherComment}</p>
            </div>
          )}

          <textarea
            rows={5}
            autoFocus
            placeholder="Write the head teacher's / principal's remark…"
            className="flex min-h-[110px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm resize-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
          />

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setCommentFor(null)} disabled={savingComment}>
              Cancel
            </Button>
            <Button onClick={saveComment} disabled={savingComment}>
              {savingComment ? "Saving…" : "Save Comment"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
}