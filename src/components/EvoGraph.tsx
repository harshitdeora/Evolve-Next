"use client";
// Interactive evolution lineage graph (React Flow).
// Columns = generations (x = generation * 260), rows = candidates within a
// generation (y = index * 95). Baseline sits alone, centered in column 0.
import { useEffect } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Edge,
  type Node,
  type NodeProps,
  type NodeTypes,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { fmtMs } from "@/lib/api";
import { STATUS_COLORS, type GraphData, type GraphNode } from "@/lib/types";

type EvoNodeData = { gn: GraphNode };
type EvoFlowNode = Node<EvoNodeData, "evo">;

const COL_GAP = 260;
const ROW_GAP = 95;
const NODE_W = 230;
const NODE_H = 64;

const nodeTypes: NodeTypes = { evo: EvoNode };

function EvoNode({ data }: NodeProps<EvoFlowNode>) {
  const gn = data.gn;
  const status = gn.status;
  const color = STATUS_COLORS[status] ?? "#64748b";
  const isWinner = gn.selected || status === "selected";

  return (
    <div
      className={`evo-card flex flex-col justify-between rounded-lg border bg-lab-2 px-2.5 py-2 ${
        isWinner ? "glow-emerald" : ""
      }`}
      style={{
        width: NODE_W,
        height: NODE_H,
        borderColor: isWinner ? "#10b981" : `${color}66`,
      }}
      title={`gen ${gn.generation} · ${gn.target} · ${gn.strategy}`}
    >
      {/* invisible handles so edges have anchor points */}
      <Handle type="target" position={Position.Left} isConnectable={false} style={{ opacity: 0 }} />
      <Handle type="source" position={Position.Right} isConnectable={false} style={{ opacity: 0 }} />

      <div className="flex items-center justify-between gap-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: color }} />
          <span className="truncate text-[11px] font-semibold text-slate-100">{gn.target}</span>
        </div>
        <span className="shrink-0 font-mono text-[10px] text-slate-400">{fmtMs(gn.time_ms)}</span>
      </div>

      <div className="truncate text-[10px] leading-tight text-muted">{gn.strategy}</div>

      <div className="flex items-center gap-1">
        <span
          className="text-[9px] font-semibold uppercase tracking-[0.08em]"
          style={{ color }}
        >
          {status}
        </span>
        {gn.is_pareto && (
          <span className="rounded border border-evolution/60 px-1 text-[9px] font-medium text-evolution">
            pareto
          </span>
        )}
        {gn.strategy_kind === "crossover" && (
          <span className="rounded border border-intelligence/60 px-1 text-[9px] font-medium text-intelligence">
            crossover
          </span>
        )}
        {isWinner && (
          <span className="rounded bg-evolution px-1 text-[9px] font-semibold text-midnight">
            selected
          </span>
        )}
      </div>
    </div>
  );
}

function buildFlow(data: GraphData): { flowNodes: EvoFlowNode[]; flowEdges: Edge[] } {
  // group by generation column (baseline pinned to generation 0)
  const cols = new Map<number, GraphNode[]>();
  for (const n of data.nodes) {
    const gen = n.id === "baseline" ? 0 : n.generation;
    const col = cols.get(gen) ?? [];
    col.push(n);
    cols.set(gen, col);
  }
  const maxRows = Math.max(1, ...Array.from(cols.values(), (c) => c.length));

  const flowNodes: EvoFlowNode[] = [];
  for (const [gen, col] of cols) {
    const sorted = [...col].sort((a, b) => {
      if (a.id === "baseline") return -1;
      if (b.id === "baseline") return 1;
      return a.id.localeCompare(b.id);
    });
    // single-node columns (e.g. the baseline) are vertically centered
    const centerOffset = sorted.length === 1 ? ((maxRows - 1) * ROW_GAP) / 2 - NODE_H / 2 : 0;
    sorted.forEach((gn, i) => {
      flowNodes.push({
        id: gn.id,
        type: "evo",
        position: { x: gen * COL_GAP, y: centerOffset + i * ROW_GAP },
        data: { gn },
      });
    });
  }

  const ids = new Set(flowNodes.map((n) => n.id));
  const flowEdges: Edge[] = data.edges
    .filter((e) => ids.has(e.from) && ids.has(e.to))
    .map((e, i) => {
      const crossover = e.type === "crossover";
      return {
        id: `e-${e.from}-${e.to}-${i}`,
        source: e.from,
        target: e.to,
        type: "default",
        className: crossover ? "edge-flow" : undefined,
        style: crossover
          ? { stroke: "#8b5cf6", strokeWidth: 1.6, strokeDasharray: "6 6" }
          : { stroke: "#10b981", strokeWidth: 1.3, opacity: 0.5 },
      };
    });

  return { flowNodes, flowEdges };
}

export default function EvoGraph({
  data,
  onSelect,
}: {
  data: GraphData;
  onSelect: (id: string) => void;
}) {
  const [nodes, setNodes, onNodesChange] = useNodesState<EvoFlowNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  useEffect(() => {
    const { flowNodes, flowEdges } = buildFlow(data);
    setNodes(flowNodes);
    setEdges(flowEdges);
  }, [data, setNodes, setEdges]);

  return (
    <div className="h-full w-full">
      <style>{`
        .react-flow__controls { box-shadow: none; }
        .react-flow__controls button {
          background: #16233a;
          border-bottom: 1px solid #1e2d42;
          border-radius: 0;
          width: 26px;
          height: 26px;
        }
        .react-flow__controls button:hover { background: #1e2d42; }
        .react-flow__controls button svg { fill: #94a3b8; }
        .react-flow__attribution {
          background: rgba(8, 15, 24, 0.55);
          color: #475569;
          font-size: 9px;
        }
        .react-flow__node { cursor: pointer; }
        .react-flow__node.selected .evo-card {
          box-shadow: 0 0 0 1.5px rgba(59, 130, 246, 0.45);
        }
        .edge-flow, .react-flow__edge.edge-flow path {
          stroke-dasharray: 6 6 !important;
          animation: dash-flow 1.2s linear infinite;
        }
      `}</style>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        nodeTypes={nodeTypes}
        onNodeClick={(_, node) => onSelect(node.id)}
        fitView
        fitViewOptions={{ padding: 0.12, maxZoom: 1 }}
        minZoom={0.08}
        maxZoom={2}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable
      >
        <Background variant={BackgroundVariant.Dots} gap={26} size={1.5} color="#1e2d42" />
        <Controls showInteractive={false} position="bottom-right" />
        <MiniMap
          position="bottom-left"
          pannable
          zoomable
          bgColor="#0a1220"
          maskColor="rgba(8, 15, 24, 0.72)"
          nodeColor={(n) => {
            const st = (n.data as EvoNodeData | undefined)?.gn?.status;
            return (st != null ? STATUS_COLORS[st] : undefined) ?? "#64748b";
          }}
          nodeStrokeColor={() => "#1e2d42"}
          style={{ width: 168, height: 116, border: "1px solid #1e2d42", borderRadius: 8 }}
        />
      </ReactFlow>
    </div>
  );
}
