cask "branchtrace" do
  version "0.2.9"
  sha256 "012afdbf6ef514748568ed5ac66a34c09ff1ea9ab13dd5793f6ec81e6c87c943"

  url "https://github.com/yangyanlei-jiang/BranchTrace/releases/download/v#{version}/BranchTrace-macOS.zip"
  name "BranchTrace"
  desc "Review Git changes along call graphs"
  homepage "https://github.com/yangyanlei-jiang/BranchTrace"

  depends_on macos: :ventura

  app "BranchTrace.app"
end
