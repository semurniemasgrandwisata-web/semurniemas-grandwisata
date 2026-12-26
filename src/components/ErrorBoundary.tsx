import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Terjadi kesalahan tidak terduga pada aplikasi.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#F8F5EE] p-6 text-[#1A1610]">
          <div className="w-full max-w-md rounded-2xl border border-[#E6DFD0] bg-white p-6 shadow-sm">
            <h2 className="text-[17px] font-extrabold text-[#1A1610]">
              Terjadi Gangguan Aplikasi
            </h2>
            <p className="mt-2 break-words text-[13px] leading-relaxed text-[#5C513D]">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 h-9 rounded-lg bg-[#16120B] px-4 text-[12.5px] font-bold text-[#F4D078] hover:bg-[#2A2215]"
            >
              Muat Ulang Aplikasi
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
