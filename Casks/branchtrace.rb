cask "branchtrace" do
  version "0.2.4"
  sha256 "6e58c60ee6f30150f773feee8a5d1e9fec86acf6a13afbda9c468a615207e5b3"

  url "https://github.com/yangyanlei-jiang/BranchTrace/releases/download/v#{version}/BranchTrace-macOS.zip"
  name "BranchTrace"
  desc "Review Git changes along call graphs"
  homepage "https://github.com/yangyanlei-jiang/BranchTrace"

  depends_on macos: :ventura

  app "BranchTrace.app"
end
