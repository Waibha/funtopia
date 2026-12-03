import React from 'react';
import { ArrowLeft, RefreshCw, AlertTriangle } from 'lucide-react';
import MinecraftBlockIcon from './minecraft/MinecraftBlockIcon';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('Unhandled UI Error caught by ARENA X 2.0 ErrorBoundary:', error, errorInfo);
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
    window.location.href = '/';
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#161310] text-white flex items-center justify-center p-6 select-none font-sans">
          <div className="max-w-md w-full mc-panel-obsidian p-6 sm:p-8 text-center">
            <div className="w-16 h-16 mc-slot-dark mx-auto flex items-center justify-center p-3 mb-4">
              <MinecraftBlockIcon type="command" className="w-full h-full" />
            </div>
            <div className="inline-flex items-center gap-2 px-3 py-1 bg-[#DF302B] text-white font-pixel text-[10px] font-bold uppercase mb-3 border-2 border-[#141210]">
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>REALM CHUNK EXCEPTION</span>
            </div>
            <h2 className="font-mc font-bold text-2xl text-[#FFD038] mb-2">
              CHUNK LOAD INTERRUPTED
            </h2>
            <p className="font-mono text-xs text-[#E6DFCE] mb-6 bg-[#12100E] p-3 border border-[#3A3530]">
              {this.state.error?.message || 'An unexpected rendering error occurred.'}
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => window.location.reload()}
                className="mc-btn-green flex-1 py-2.5 px-4 text-xs font-mono font-bold flex items-center justify-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>RESPAWN</span>
              </button>
              <button
                onClick={this.handleReset}
                className="mc-btn-stone flex-1 py-2.5 px-4 text-xs font-mono font-bold flex items-center justify-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>TITLE SCREEN</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
