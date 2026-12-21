cask "branchtrace" do
  version "0.1.5"
  sha256 "8aae3b196a30d592e5eb39ffe6308a3006fe465d2eda19dd4391d4a5e2cac647"

  url "https://github.com/yangyanlei-jiang/BranchTrace/releases/download/v#{version}/BranchTrace-macOS.zip"
  name "BranchTrace"
  desc "Review Git changes along call graphs"
  homepage "https://github.com/yangyanlei-jiang/BranchTrace"

  depends_on macos: :ventura

  app "BranchTrace.app"
end
