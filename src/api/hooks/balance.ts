import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../client'
import type { components } from '../types'

type UserBalanceDTO = components['schemas']['UserBalanceDTO']
type UserSettlementDTO = components['schemas']['UserSettlementDTO']
type SettlementDTO = components['schemas']['SettlementDTO']
type PagePaymentDTO = components['schemas']['PagePaymentDTO']
type PaymentDTO = components['schemas']['PaymentDTO']

const PAGE_SIZE = 20
// Radice comune dei bilanci globali; quelli di gruppo vivono sotto ['groups', ...]
// così le mutazioni delle spese (che invalidano 'groups' e 'balance') aggiornano tutto.
const BALANCE_ROOT = ['balance'] as const
const GROUPS_ROOT = ['groups'] as const
const PAYMENTS_ROOT = ['payments'] as const

// Saldo globale dell'utente autenticato.
export function useMyBalance() {
  return useQuery({
    queryKey: [...BALANCE_ROOT, 'me'],
    queryFn: async () => (await api.get<UserBalanceDTO>('/balance/me')).data,
  })
}

// "Chi deve a chi" globale, dal punto di vista dell'utente autenticato.
export function useMySettlements() {
  return useQuery({
    queryKey: [...BALANCE_ROOT, 'settlements'],
    queryFn: async () => (await api.get<UserSettlementDTO[]>('/balance/settlements')).data,
  })
}

// Saldo dell'utente autenticato nel gruppo.
export function useGroupBalance(groupId: number) {
  return useQuery({
    queryKey: [...GROUPS_ROOT, 'balance', groupId],
    queryFn: async () => (await api.get<UserBalanceDTO>(`/groups/${groupId}/balance`)).data,
  })
}

// "Chi deve a chi" nel gruppo, dal punto di vista dell'utente autenticato.
export function useGroupSettlements(groupId: number) {
  return useQuery({
    queryKey: [...GROUPS_ROOT, 'settlements', groupId],
    queryFn: async () =>
      (await api.get<UserSettlementDTO[]>(`/groups/${groupId}/settlements`)).data,
  })
}

// Trasferimenti netti tra tutti i membri del gruppo.
export function useGroupSimplifiedSettlements(groupId: number) {
  return useQuery({
    queryKey: [...GROUPS_ROOT, 'simplified-settlements', groupId],
    queryFn: async () =>
      (await api.get<SettlementDTO[]>(`/groups/${groupId}/simplified-settlements`)).data,
  })
}

// Cronologia rimborsi paginata. Senza filtri (Home): solo quelli in cui
// l'utente è payer o payee. Con friendId: solo i rimborsi personali con
// quell'amico. Con groupId: tutti i rimborsi del gruppo, anche tra altri
// membri. I filtri entrano in query key e params solo se valorizzati, così
// la chiamata della Home resta esattamente { page, size }.
export type PaymentsFilters = { friendId?: number; groupId?: number }

export function usePayments(page: number, filters?: PaymentsFilters) {
  const friendId = filters?.friendId
  const groupId = filters?.groupId
  return useQuery({
    queryKey: [...PAYMENTS_ROOT, 'list', page, friendId ?? null, groupId ?? null],
    queryFn: async () =>
      (
        await api.get<PagePaymentDTO>('/payments', {
          params: {
            page,
            size: PAGE_SIZE,
            ...(friendId != null ? { friendId } : {}),
            ...(groupId != null ? { groupId } : {}),
          },
        })
      ).data,
    placeholderData: keepPreviousData,
  })
}

// Rimborso effettuato (payeeId) o ricevuto (payerId): il backend ricava
// l'altro partecipante dall'utente autenticato. Il groupId va passato sempre
// se il debito è di gruppo; senza groupId salda solo i debiti personali.
// Il backend risponde 409 se l'importo supera il debito effettivo.
type CreatePaymentInput = {
  amount: number
  groupId?: number
  notes?: string
} & (
  | { payeeId: number; payerId?: never }
  | { payerId: number; payeeId?: never }
)

export function useCreatePayment() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: CreatePaymentInput) => {
      const { amount, groupId, notes } = input
      const params = {
        amount,
        ...(groupId != null ? { groupId } : {}),
        ...(notes ? { notes } : {}),
      }
      if ('payerId' in input && input.payerId != null) {
        return (
          await api.post<PaymentDTO>('/payments/received', null, {
            params: { payerId: input.payerId, ...params },
          })
        ).data
      }
      return (
        await api.post<PaymentDTO>('/payments', null, {
          params: { payeeId: input.payeeId, ...params },
        })
      ).data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: BALANCE_ROOT })
      queryClient.invalidateQueries({ queryKey: GROUPS_ROOT })
      queryClient.invalidateQueries({ queryKey: PAYMENTS_ROOT })
    },
  })
}

// Il creditore (utente autenticato) "dimentica" l'intero debito che un utente
// ELIMINATO ha verso di lui: il backend lo estingue con un Payment automatico.
// 400 se il payer non è eliminato o non ha debiti; 404 se inesistente.
export function useForgiveDebt() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ payerId, groupId }: { payerId: number; groupId?: number }) =>
      (
        await api.post<PaymentDTO>('/payments/forgive', null, {
          params: { payerId, groupId },
        })
      ).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: BALANCE_ROOT })
      queryClient.invalidateQueries({ queryKey: GROUPS_ROOT })
      queryClient.invalidateQueries({ queryKey: PAYMENTS_ROOT })
    },
  })
}
