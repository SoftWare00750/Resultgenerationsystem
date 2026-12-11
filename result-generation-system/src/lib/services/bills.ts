/**
 * services/bills.ts
 * Bills (school fees) — admins create/publish them per class; parents and
 * teachers read the published ones that concern their wards / classes.
 * The backend does all role + class scoping, so the same GET works for every role.
 */

import { api } from '../api';
import { Bill, BillInput, BillItem, BillWard, Term } from '../types';

interface BackendBill {
  id: string;
  title: string;
  description?: string | null;
  term?: Term | null;
  session?: string | null;
  items: BillItem[];
  total_amount: number;
  due_date?: string | null;
  payment_instructions?: string | null;
  published: boolean;
  published_at?: string | null;
  classes: string[];
  wards?: BillWard[];
  created_at: string;
  updated_at?: string;
}

function mapBill(b: BackendBill): Bill {
  return {
    $id: b.id,
    title: b.title,
    description: b.description ?? undefined,
    term: b.term ?? undefined,
    session: b.session ?? undefined,
    items: b.items ?? [],
    totalAmount: Number(b.total_amount),
    dueDate: b.due_date ?? undefined,
    paymentInstructions: b.payment_instructions ?? undefined,
    published: b.published,
    publishedAt: b.published_at ?? undefined,
    classes: b.classes ?? [],
    wards: b.wards,
    createdAt: b.created_at,
    updatedAt: b.updated_at,
  };
}

function toBody(data: Partial<BillInput>) {
  const body: Record<string, unknown> = {};
  if (data.title !== undefined) body.title = data.title;
  if (data.description !== undefined) body.description = data.description;
  if (data.term !== undefined) body.term = data.term || null;
  if (data.session !== undefined) body.session = data.session;
  if (data.items !== undefined) body.items = data.items;
  if (data.dueDate !== undefined) body.dueDate = data.dueDate || null;
  if (data.paymentInstructions !== undefined) body.paymentInstructions = data.paymentInstructions;
  if (data.classIds !== undefined) body.classIds = data.classIds;
  if (data.published !== undefined) body.published = data.published;
  return body;
}

export const billsService = {
  /** Admin: every bill (drafts included). Teacher/parent: published bills that concern them. */
  async getBills(opts: { className?: string; published?: boolean } = {}): Promise<Bill[]> {
    const qs = new URLSearchParams();
    if (opts.className) qs.set('class', opts.className);
    if (opts.published !== undefined) qs.set('published', String(opts.published));
    const rows = await api.get<BackendBill[]>(`/bills${qs.toString() ? `?${qs}` : ''}`);
    return rows.map(mapBill);
  },

  async getBill(billId: string): Promise<Bill> {
    return mapBill(await api.get<BackendBill>(`/bills/${billId}`));
  },

  async createBill(data: BillInput): Promise<Bill> {
    return mapBill(await api.post<BackendBill>('/bills', toBody(data)));
  },

  async updateBill(billId: string, data: Partial<BillInput>): Promise<Bill> {
    return mapBill(await api.patch<BackendBill>(`/bills/${billId}`, toBody(data)));
  },

  async setPublished(billId: string, published: boolean): Promise<Bill> {
    return mapBill(await api.patch<BackendBill>(`/bills/${billId}`, { published }));
  },

  async deleteBill(billId: string): Promise<void> {
    await api.del(`/bills/${billId}`);
  },
};
