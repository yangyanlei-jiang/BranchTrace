cask "branchtrace" do
  version "0.2.8"
  sha256 "0574d4ef6b0fbf7a393a0df0d1e1a4bb78a1311cce18b1c3a94025305c900d5b"

  url "https://github.com/yangyanlei-jiang/BranchTrace/releases/download/v#{version}/BranchTrace-macOS.zip"
  name "BranchTrace"
  desc "Review Git changes along call graphs"
  homepage "https://github.com/yangyanlei-jiang/BranchTrace"

  depends_on macos: :ventura

  app "BranchTrace.app"
end
