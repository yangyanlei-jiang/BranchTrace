cask "branchtrace" do
  version "0.1.3"
  sha256 "136a2c2c22318787e91ef22fdc275cce4f02b6a0b35b76a3f6f793188d67e54a"

  url "https://github.com/yangyanlei-jiang/BranchTrace/releases/download/v#{version}/BranchTrace-macOS.zip"
  name "BranchTrace"
  desc "Review Git changes along call graphs"
  homepage "https://github.com/yangyanlei-jiang/BranchTrace"

  depends_on macos: :ventura

  app "BranchTrace.app"
end
