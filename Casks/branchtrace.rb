cask "branchtrace" do
  version "0.2.5"
  sha256 "052a8c40738636fd5529a46551430cc62c63a510dd116bc509f27e0cb1e851ba"

  url "https://github.com/yangyanlei-jiang/BranchTrace/releases/download/v#{version}/BranchTrace-macOS.zip"
  name "BranchTrace"
  desc "Review Git changes along call graphs"
  homepage "https://github.com/yangyanlei-jiang/BranchTrace"

  depends_on macos: :ventura

  app "BranchTrace.app"
end
