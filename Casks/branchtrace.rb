cask "branchtrace" do
  version "0.2.1"
  sha256 "20ef7f8e9a9519679079dde43834a36ef59ed0445860aa13e95b1a16101736d6"

  url "https://github.com/yangyanlei-jiang/BranchTrace/releases/download/v#{version}/BranchTrace-macOS.zip"
  name "BranchTrace"
  desc "Review Git changes along call graphs"
  homepage "https://github.com/yangyanlei-jiang/BranchTrace"

  depends_on macos: :ventura

  app "BranchTrace.app"
end
