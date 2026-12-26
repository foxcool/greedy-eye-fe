'use client'

import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { AssetPicker, assetLabel } from '@/components/asset/asset-picker'
import type { Account, Asset, Holding } from '@/lib/api/backend-types'
import { decimalStringToRaw, rawToDecimalString } from '@/lib/api/backend-types'

const schema = z.object({
  assetId: z.string().min(1, 'Asset is required'),
  accountId: z.string().min(1, 'Account is required'),
  amount: z.string().refine((v) => /^\d*(\.\d*)?$/.test(v.trim()) && /\d/.test(v), 'Must be a non-negative number'),
})

type FormValues = z.infer<typeof schema>

interface HoldingFormProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (values: { assetId: string; accountId: string; amountRaw: string; decimals: number }) => void
  isLoading?: boolean
  initial?: Holding
  /** The asset of `initial`, for its label; a new holding picks one by search. */
  asset?: Asset
  accounts: Account[]
  decimals?: number
}

const DEFAULT_DECIMALS = 8

export function HoldingForm({
  open,
  onOpenChange,
  onSubmit,
  isLoading,
  initial,
  asset,
  accounts,
  decimals = DEFAULT_DECIMALS,
}: HoldingFormProps) {
  const { register, handleSubmit, reset, setValue, setError, watch, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      assetId: initial?.assetId ?? '',
      accountId: initial?.accountId ?? '',
      amount: initial ? rawToDecimalString(initial.amount, initial.decimals) : '',
    },
  })

  const [picked, setPicked] = useState<Asset | undefined>()

  useEffect(() => {
    if (open) {
      setPicked(undefined)
      reset({
        assetId: initial?.assetId ?? '',
        accountId: initial?.accountId ?? '',
        amount: initial ? rawToDecimalString(initial.amount, initial.decimals) : '',
      })
    }
  }, [open, initial, reset])

  function submit(values: FormValues) {
    // The default is for a new holding only: one that came without decimals has 0.
    const assetDecimals = initial ? (initial.decimals ?? 0) : decimals
    // Exact text-to-integer, no float: an unedited save of 1234.567890123456789012
    // used to go out as "1.2345678901234568e+21".
    let amountRaw: string
    try {
      amountRaw = decimalStringToRaw(values.amount, assetDecimals)
    } catch (e) {
      setError('amount', { message: e instanceof Error ? e.message : 'Invalid amount' })
      return
    }
    onSubmit({
      assetId: values.assetId,
      accountId: values.accountId,
      amountRaw,
      decimals: assetDecimals,
    })
  }

  const accountId = watch('accountId')

  const selectedAsset = initial ? asset : picked

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{initial ? 'Edit Holding' : 'Add Holding'}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit(submit)} className="space-y-4">
          <div className="space-y-1">
            <Label>Asset</Label>
            {initial ? (
              <p className="text-sm">{asset ? assetLabel(asset) : initial.assetId}</p>
            ) : picked ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm">{assetLabel(picked)}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setPicked(undefined)
                    setValue('assetId', '')
                  }}
                >
                  Change
                </Button>
              </div>
            ) : (
              <AssetPicker
                onSelect={(a) => {
                  setPicked(a)
                  setValue('assetId', a.id, { shouldValidate: true })
                }}
              />
            )}
            {errors.assetId && <p className="text-sm text-destructive">{errors.assetId.message}</p>}
          </div>

          <div className="space-y-1">
            <Label>Account</Label>
            <Select
              value={accountId}
              onValueChange={(v) => setValue('accountId', v)}
              disabled={!!initial}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select account…" />
              </SelectTrigger>
              <SelectContent>
                {accounts.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.accountId && <p className="text-sm text-destructive">{errors.accountId.message}</p>}
          </div>

          <div className="space-y-1">
            <Label htmlFor="holding-amount">
              Amount{selectedAsset?.symbol ? ` (${selectedAsset.symbol})` : ''}
            </Label>
            <Input
              id="holding-amount"
              {...register('amount')}
              placeholder="0.0"
              type="number"
              step="any"
              min="0"
            />
            {errors.amount && <p className="text-sm text-destructive">{errors.amount.message}</p>}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={isLoading}>
              {isLoading ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
