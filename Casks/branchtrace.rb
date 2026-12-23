cask "branchtrace" do
  version "0.2.2"
  sha256 "643a412f550c1362383fb4f4e87ea032b64dac7a8c344ab2477abe529963c66c"

  url "https://github.com/yangyanlei-jiang/BranchTrace/releases/download/v#{version}/BranchTrace-macOS.zip"
  name "BranchTrace"
  desc "Review Git changes along call graphs"
  homepage "https://github.com/yangyanlei-jiang/BranchTrace"

  depends_on macos: :ventura

  app "BranchTrace.app"
end
