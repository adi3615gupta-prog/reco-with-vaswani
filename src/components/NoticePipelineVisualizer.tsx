import React from 'react';
import { motion } from 'framer-motion';
import { Download, FileSearch, ShieldCheck, Sparkles, FileCheck, CheckCircle2, Clock } from 'lucide-react';

export type PipelineStage = 1 | 2 | 3 | 4 | 5;

interface NoticePipelineVisualizerProps {
    currentStage: PipelineStage;
    isProcessing: boolean;
    stageMessage?: string;
    stageLabels?: string[];
    onViewPrivacyVault?: () => void;
}

const STAGES = [
    {
        stage: 1,
        title: 'Portal Sync / Ingest',
        short: 'Ingest',
        icon: Download,
        color: 'text-blue-700',
        bgColor: 'bg-blue-500/10',
        borderColor: 'border-blue-500/30'
    },
    {
        stage: 2,
        title: 'Local OCR & Extraction',
        short: 'OCR',
        icon: FileSearch,
        color: 'text-amber-700',
        bgColor: 'bg-amber-500/10',
        borderColor: 'border-amber-500/30'
    },
    {
        stage: 3,
        title: 'Zero-Trust PII Masking',
        short: 'PII Mask',
        icon: ShieldCheck,
        color: 'text-emerald-700',
        bgColor: 'bg-emerald-500/10',
        borderColor: 'border-emerald-500/30'
    },
    {
        stage: 4,
        title: 'Statutory Legal AI',
        short: 'Legal AI',
        icon: Sparkles,
        color: 'text-purple-700',
        bgColor: 'bg-purple-500/10',
        borderColor: 'border-purple-500/30'
    },
    {
        stage: 5,
        title: 'Re-Hydration & Export',
        short: 'Export',
        icon: FileCheck,
        color: 'text-cyan-700',
        bgColor: 'bg-cyan-500/10',
        borderColor: 'border-cyan-500/30'
    }
];

export const NoticePipelineVisualizer: React.FC<NoticePipelineVisualizerProps> = ({
    currentStage,
    isProcessing,
    stageMessage,
    stageLabels,
    onViewPrivacyVault
}) => {
    const activeStages = stageLabels && stageLabels.length === 5
        ? STAGES.map((st, idx) => ({ ...st, short: stageLabels[idx] }))
        : STAGES;
    return (
        <div className="rounded-xl border border-slate-200/80 bg-white shadow-xs px-3.5 py-2.5 relative overflow-hidden">
            {/* Top Bar with Live Processing Message */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2.5 pb-2 border-b border-slate-200">
                <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-800">
                        Autonomous 5-Stage Defense Pipeline
                    </span>
                    {isProcessing && (
                        <span className="text-[11px] font-mono text-purple-700 font-bold animate-pulse ml-2">
                            • {stageMessage || 'Processing stage...'}
                        </span>
                    )}
                </div>

                {onViewPrivacyVault && (
                    <button
                        onClick={onViewPrivacyVault}
                        className="text-[11px] font-mono px-2.5 py-0.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 font-bold border border-emerald-500/30 transition-all flex items-center gap-1.5 self-start sm:self-auto"
                    >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Inspect Privacy Vault Diff
                    </button>
                )}
            </div>

            {/* Stepper: one-line pills with a short step name */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 relative">
                {activeStages.map((s, idx) => {
                    const isCompleted = currentStage > s.stage;
                    const isCurrent = currentStage === s.stage;
                    const Icon = s.icon;

                    return (
                        <motion.div
                            key={s.stage}
                            title={`${s.title}`}
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: idx * 0.08 }}
                            className={`relative overflow-hidden flex items-center gap-2 px-2.5 py-1.5 rounded-full border transition-all min-w-0 ${
                                isCurrent
                                    ? `${s.bgColor} ${s.borderColor} shadow-xs`
                                    : isCompleted
                                    ? 'bg-emerald-50/70 border-emerald-200'
                                    : 'bg-slate-50 border-slate-200 opacity-60'
                            }`}
                        >
                            {/* Animated Active Top Glow */}
                            {isCurrent && isProcessing && (
                                <motion.div
                                    layoutId="pipelineGlow"
                                    className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-emerald-400 via-purple-500 to-blue-400 animate-pulse"
                                />
                            )}

                            <span className={`text-[10px] font-mono font-bold px-1.5 py-px rounded shrink-0 ${
                                isCompleted
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : isCurrent
                                    ? 'bg-blue-600 text-white'
                                    : 'bg-slate-100 text-slate-700'
                            }`}>
                                0{s.stage}
                            </span>

                            {isCompleted ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                            ) : isCurrent && isProcessing ? (
                                <Clock className="w-3.5 h-3.5 text-amber-700 animate-spin shrink-0" />
                            ) : (
                                <Icon className={`w-3.5 h-3.5 shrink-0 ${s.color}`} />
                            )}

                            <span className={`text-[11px] font-bold leading-none whitespace-nowrap truncate ${
                                isCurrent ? 'text-blue-950' : isCompleted ? 'text-emerald-950' : 'text-slate-700'
                            }`}>
                                {s.short}
                            </span>
                        </motion.div>
                    );
                })}
            </div>
        </div>
    );
};
