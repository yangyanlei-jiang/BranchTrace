cask "branchtrace" do
  version "0.1.4"
  sha256 "8a3ee7b2a67732f30eddfb64c0fc6605fea97df2f65c23ea1fd7c4f14ba06eaa"

  url "https://github.com/yangyanlei-jiang/BranchTrace/releases/download/v#{version}/BranchTrace-macOS.zip"
  name "BranchTrace"
  desc "Review Git changes along call graphs"
  homepage "https://github.com/yangyanlei-jiang/BranchTrace"

  depends_on macos: :ventura

  app "BranchTrace.app"
end
