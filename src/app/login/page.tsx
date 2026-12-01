import { effectiveRoles, getSession } from "@/lib/auth";
import { homeFor } from "@/lib/services";
import { prisma } from "@/lib/db";
import { redirect } from "next/navigation";
import Image from "next/image";
import LoginForm from "./LoginForm";
import AnimatedTitle from "@/components/AnimatedTitle";
import { titleFont } from "../title-font";

export default async function LoginPage() {
  const session = await getSession();
  if (session) {
    const user = await prisma.user.findUnique({ where: { id: session.userId } });
    // Only redirect for a still-valid account. A stale cookie (account
    // deleted/deactivated since the token was issued) falls through to the
    // form below instead of trusting the JWT payload — otherwise this page
    // and the protected-page guard would redirect to each other forever.
    // The cookie itself is harmless; it gets overwritten on the next login.
    if (user && user.active) {
      redirect(homeFor(effectiveRoles(user)));
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center overflow-x-clip px-4">
      <div className="w-full max-w-md animate-rise-in">
        <div className="text-center mb-8">
          <Image
            src="/logo.webp"
            alt="Đại học Y Hà Nội - Phân hiệu Thanh Hóa"
            width={120}
            height={120}
            priority
            className="mx-auto mb-5 h-28 w-28 rounded-full object-cover bg-white animate-logo-float"
          />
          {/* Letters trot in, then join into one red-to-blue line whose colours sweep left to right. */}
          <AnimatedTitle
            title="Dịch vụ tổng hợp"
            subtitle="Phân hiệu Đại học Y Hà Nội tại tỉnh Thanh Hóa"
            fontClassName={titleFont.className}
          />
        </div>
        <LoginForm />
      </div>
    </div>
  );
}
