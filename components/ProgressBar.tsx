import React from 'react';

interface ProgressBarProps {
  progress: number;
  message: string;
}

const ProgressBar: React.FC<ProgressBarProps> = ({ progress, message }) => {
  return (
    <div className="bg-white p-6 rounded-lg shadow-xl w-full max-w-sm flex flex-col items-center">
      <p className="text-lg font-semibold text-indigo-700 mb-3 text-center">{message}</p>
      <div className="w-full bg-gray-200 rounded-full h-4 mb-3">
        <div
          className="bg-indigo-600 h-4 rounded-full transition-all duration-300 ease-out"
          style={{ width: `${progress}%` }}
          role="progressbar"
          aria-valuenow={progress}
          aria-valuemin={0}
          aria-valuemax={100}
        ></div>
      </div>
      <p className="text-sm text-gray-600">{progress}% completado</p>
    </div>
  );
};

export default ProgressBar;