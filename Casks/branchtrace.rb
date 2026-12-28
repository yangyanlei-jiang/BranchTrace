cask "branchtrace" do
  version "0.2.6"
  sha256 "2c3f16cd55c31a6156cb3dda97ac906a5479224e62279c098ee8eee87afd4a3e"

  url "https://github.com/yangyanlei-jiang/BranchTrace/releases/download/v#{version}/BranchTrace-macOS.zip"
  name "BranchTrace"
  desc "Review Git changes along call graphs"
  homepage "https://github.com/yangyanlei-jiang/BranchTrace"

  depends_on macos: :ventura

  app "BranchTrace.app"
end
