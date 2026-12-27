'use client'

import { useMemo } from 'react'
import { Treemap, ResponsiveContainer, Tooltip } from 'recharts'
import type { HeatmapNode, HeatmapNodeMember } from '@/lib/api/backend-types'
import { formatCurrency } from '@/lib/mocks'
import { cn } from '@/lib/utils'
import { groupedMembers, TileMembers } from './tile-members'

// Change % beyond which the tile color saturates (coin360 convention).
const COLOR_CLAMP = 8

interface TileDatum {
  id: string
  /** Tile identity: recharts keys a tile by position and name, so this is the
   *  node id — two same-ticker tiles at one point would otherwise collide. */
  name: string
  /** What the tile says: the symbol, which two assets may share. */
  label: string
  size: number
  /** Absent when the change over the window is not known, which is not zero. */
  colorValue?: number
  price?: number
  assetId?: string
  /** Rows behind a grouped tile; empty for an ordinary one. */
  members?: HeatmapNodeMember[]
  [key: string]: string | number | HeatmapNodeMember[] | undefined
}

// Tile fill interpolates between the card background and the market
// up/down tokens, so the map follows both style and scheme automatically.
function tileFill(change: number): string {
  const clamped = Math.max(-COLOR_CLAMP, Math.min(COLOR_CLAMP, change))
  if (Math.abs(clamped) < 0.05) {
    return 'color-mix(in oklab, var(--muted) 70%, var(--card))'
  }
  const tone = clamped > 0 ? 'var(--ge-up)' : 'var(--ge-down)'
  const strength = 25 + (Math.abs(clamped) / COLOR_CLAMP) * 55
  return `color-mix(in oklab, ${tone} ${strength}%, var(--card))`
}

function tileText(change: number): string {
  // Saturated tiles get white text; pale ones keep the theme foreground.
  return Math.abs(change) > 4 ? '#FFFFFF' : 'var(--foreground)'
}

export function formatChange(change: number | undefined): string {
  if (change === undefined) return '—'
  return `${change >= 0 ? '+' : ''}${change.toFixed(1)}%`
}

interface TileProps {
  x?: number
  y?: number
  width?: number
  height?: number
  label?: string
  colorValue?: number
  assetId?: string
  // Set by the treemap: 0 for the root, 1 for the tiles of a flat map.
  depth?: number
  onLeafClick?: LeafClickHandler
}

/**
 * The event travels with the id so the caller can honour cmd/ctrl-click: an SVG
 * tile has no <a> the browser would open in a new tab by itself.
 */
export type LeafClickHandler = (
  assetId: string,
  e: React.MouseEvent | React.KeyboardEvent
) => void

export function HeatTile(props: TileProps) {
  const { x = 0, y = 0, width = 0, height = 0, label, colorValue, assetId, depth, onLeafClick } = props
  // The treemap renders its root through the same content as the tiles. The
  // root has no label and no change, so drawing it put a stray "+0.0%" in the
  // middle of the map.
  if (depth === 0) return null
  if (width <= 0 || height <= 0) return null

  // A narrow tile turns its symbol on its side when that gives it more room.
  // The width is estimated: an average capital at the smallest size, 10 px.
  const fitsAcross = (label?.length ?? 0) * 7.5 <= width - 6
  const vertical = width <= 52 && height > width && !fitsAcross
  const [along, across] = vertical ? [height, width] : [width, height]
  // Below this not even a shortened symbol is readable.
  const showLabel = along >= 24 && across >= 14
  const line = Math.min(20, across - 2)
  const showChange = width > 52 && height > 44
  const clickable = Boolean(assetId && onLeafClick)
  // An unknown change is drawn in the neutral colours of a flat one.
  const textColor = tileText(colorValue ?? 0)

  // Focusable and Enter-activated, so the map is not a mouse-only way in. The
  // label is the tile's symbol; the tooltip that carries the numbers is hover-only.
  return (
    <g
      onClick={clickable ? (e) => onLeafClick!(assetId!, e) : undefined}
      onKeyDown={
        clickable
          ? (e) => {
              if (e.key === 'Enter') onLeafClick!(assetId!, e)
            }
          : undefined
      }
      tabIndex={clickable ? 0 : undefined}
      role={clickable ? 'link' : undefined}
      aria-label={clickable ? `Open ${label ?? 'asset'}` : undefined}
      className={clickable ? 'cursor-pointer outline-none [&:focus-visible>rect]:stroke-[var(--ring)] [&:focus-visible>rect]:stroke-2 hover:opacity-90' : undefined}
    >
      <rect
        x={x + 1}
        y={y + 1}
        width={Math.max(width - 2, 0)}
        height={Math.max(height - 2, 0)}
        rx={2}
        fill={tileFill(colorValue ?? 0)}
      />
      {showLabel && (
        // HTML, because SVG text has no ellipsis: a long symbol ran over both edges.
        <foreignObject
          x={vertical ? x + (width - line) / 2 : x + 3}
          y={vertical ? y + 3 : y + height / 2 - (showChange ? 19 : line / 2)}
          width={vertical ? line : width - 6}
          height={vertical ? height - 6 : line}
        >
          <div
            className={cn('truncate text-center font-semibold', vertical && 'h-full [writing-mode:vertical-rl]')}
            style={{ color: textColor, fontSize: Math.min(14, Math.max(10, width / 8)), lineHeight: `${line}px` }}
          >
            {label}
          </div>
        </foreignObject>
      )}
      {showChange && (
        <text
          x={x + width / 2}
          y={y + height / 2 + 14}
          textAnchor="middle"
          fill={textColor}
          fontSize={11}
          opacity={0.85}
        >
          {formatChange(colorValue)}
        </text>
      )}
    </g>
  )
}

interface TooltipEntry {
  payload?: TileDatum
}

export function HeatTooltip({ active, payload }: { active?: boolean; payload?: TooltipEntry[] }) {
  const datum = payload?.[0]?.payload
  if (!active || !datum) return null
  return (
    <div className="rounded-md border border-border bg-popover px-3 py-2 text-sm shadow-md">
      <p className="font-medium text-popover-foreground">{datum.label}</p>
      <p className="text-muted-foreground tabular-nums">{formatCurrency(datum.size)}</p>
      <p
        className="text-muted-foreground tabular-nums"
        style={
          datum.colorValue === undefined
            ? undefined
            : { color: datum.colorValue >= 0 ? 'var(--ge-up)' : 'var(--ge-down)' }
        }
      >
        {formatChange(datum.colorValue)}
      </p>
      {datum.price !== undefined && (
        <p className="text-xs text-muted-foreground tabular-nums">
          price {formatCurrency(datum.price)}
        </p>
      )}
      {datum.members && datum.members.length > 0 && (
        <TileMembers members={datum.members} className="mt-1 border-t border-border pt-1" />
      )}
    </div>
  )
}

export interface HeatmapProps {
  /** Leaf nodes only (parentId is ignored — group presentation is the caller's job). */
  nodes: HeatmapNode[]
  height?: number | `${number}%`
  onLeafClick?: LeafClickHandler
}

/**
 * Flat treemap: tile size = node.size, tile color = node.colorValue
 * (signed change %, red↔green through the design tokens).
 */
export function Heatmap({ nodes, height = '100%', onLeafClick }: HeatmapProps) {
  const data: TileDatum[] = useMemo(
    () =>
      nodes
        .filter(n => (n.size ?? 0) > 0)
        .map(n => ({
          id: n.id,
          name: n.id,
          label: n.label ?? n.id,
          size: n.size ?? 0,
          colorValue: n.colorValue,
          price: n.price,
          assetId: n.assetId,
          members: groupedMembers(n),
        })),
    [nodes]
  )

  if (data.length === 0) {
    return (
      <div className="flex items-center justify-center h-full text-sm text-muted-foreground">
        No priced holdings to display
      </div>
    )
  }

  return (
    <ResponsiveContainer width="100%" height={height}>
      <Treemap
        data={data}
        dataKey="size"
        stroke="none"
        isAnimationActive={false}
        content={<HeatTile onLeafClick={onLeafClick} />}
      >
        <Tooltip content={<HeatTooltip />} />
      </Treemap>
    </ResponsiveContainer>
  )
}
