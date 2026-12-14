import { DotLottieReact } from '@lottiefiles/dotlottie-react';

export default function DotLottieCanvas({ src }) {
  return <DotLottieReact src={src} loop autoplay />;
}
