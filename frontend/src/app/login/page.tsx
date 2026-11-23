import PoolBackground from "../../components/PoolBackground";
import LoginCard from "../../components/LoginCard";

export default function Login() {
  return (
    <div className="relative min-h-[100dvh] w-full flex flex-col justify-center overflow-x-hidden overflow-y-auto py-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
      <PoolBackground />
      <div className="relative z-10 w-full my-auto">
        <LoginCard />
      </div>
    </div>
  );
}
