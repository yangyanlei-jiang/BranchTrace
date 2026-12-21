cask "branchtrace" do
  version "0.1.2"
  sha256 "1e541760860f56b51b9a93c4a31d9b4abd0cf6b8a4b010f30b83bf541bb18944"

  url "https://github.com/yangyanlei-jiang/BranchTrace/releases/download/v#{version}/BranchTrace-macOS.zip"
  name "BranchTrace"
  desc "Review Git changes along call graphs"
  homepage "https://github.com/yangyanlei-jiang/BranchTrace"

  depends_on macos: :ventura

  app "BranchTrace.app"
end
