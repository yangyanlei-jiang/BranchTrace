cask "branchtrace" do
  version "0.2.7"
  sha256 "2430778c0c2d34c07ebc293b34951fc2548a62cc8628bf13e12e7414b1e9d21b"

  url "https://github.com/yangyanlei-jiang/BranchTrace/releases/download/v#{version}/BranchTrace-macOS.zip"
  name "BranchTrace"
  desc "Review Git changes along call graphs"
  homepage "https://github.com/yangyanlei-jiang/BranchTrace"

  depends_on macos: :ventura

  app "BranchTrace.app"
end
